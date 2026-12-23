import { execSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelContract,
  createContractFromTemplate,
  fundContractEscrow,
  signContractAsContractor,
} from "@/domain/services/contract.service";
import {
  submitEvidenceBundle,
  uploadEvidenceForItem,
} from "@/domain/services/evidence.service";
import {
  acceptAndReleaseEscrow,
  adjudicateEvidenceItem,
  processExpiredReviewTimeouts,
} from "@/domain/services/review.service";
import { verifyGlobalAccountingIdentity } from "@/domain/ledger/ledger-engine";
import {
  contractorPayableCode,
  escrowHoldingCode,
} from "@/domain/ledger/accounts";
import { StripeConnectRailProvider } from "@/providers/payments/stripe-connect.rail";
import { S3StorageProvider } from "@/providers/storage/s3.storage";
import { executeIdempotent } from "@/security/idempotency";
import {
  AppError,
  BusinessRuleError,
  IdempotencyConflictError,
} from "@/lib/errors";
import {
  createIsolatedPrismaClient,
  ensureSqlitePragmas,
  type AppPrismaClient,
} from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";
import { hashCanonicalJson, sha256Hex } from "@/security/crypto";

describe("Security, Concurrency Race, Cancellation & Production Skeletons", () => {
  let tmpDir: string;
  let db: AppPrismaClient;
  let vendorSession: SessionPayload;
  let driverSession: SessionPayload;
  let templateId: string;
  let templateV1Id: string;
  let orgId: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "te-sec-test-"));
    const dbUrl = `file:${path.join(tmpDir, "sec.db")}`;
    process.env.STORAGE_ROOT = path.join(tmpDir, "storage");

    execSync("npx prisma db push --skip-generate", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });

    db = createIsolatedPrismaClient(dbUrl);
    await ensureSqlitePragmas(db);

    const vendorUser = await db.user.create({
      data: { email: "v@sec.test", fullName: "Vendor Sec" },
    });
    const driverUser = await db.user.create({
      data: { email: "d@sec.test", fullName: "Driver Sec" },
    });
    const org = await db.organization.create({
      data: {
        name: "Sec Travel",
        slug: "sec-travel",
        inviteCode: "SEC-VIP-1",
        demoBankBalanceCents: 500_000,
      },
    });
    orgId = org.id;
    await db.organizationMember.create({
      data: { organizationId: org.id, userId: vendorUser.id, role: "OWNER" },
    });
    await db.vendorContractorConnection.create({
      data: {
        vendorOrgId: org.id,
        contractorUserId: driverUser.id,
        invitedByUserId: vendorUser.id,
        inviteEmail: driverUser.email,
        inviteTokenHash: sha256Hex("sec-conn-1"),
        status: "ACTIVE",
        payoutOnboardingStatus: "VERIFIED",
      },
    });

    const tpl = await db.contractTemplate.create({
      data: {
        organizationId: org.id,
        createdByUserId: vendorUser.id,
        name: "Charter Sec",
        slug: "charter-sec",
      },
    });
    templateId = tpl.id;
    const v1 = await db.contractTemplateVersion.create({
      data: {
        templateId: tpl.id,
        versionNumber: 1,
        createdByUserId: vendorUser.id,
        title: "Charter v1",
        bodyMarkdown: "Original v1 terms for {{trip_code}} at {{fare_amount}}",
        contentHash: hashCanonicalJson({ v: 1 }),
        isPublished: true,
      },
    });
    templateV1Id = v1.id;

    await db.evidentiaryRequirementDef.create({
      data: {
        organizationId: org.id,
        templateVersionId: v1.id,
        code: "BOARDING_PIN",
        label: "Boarding PIN",
        instructions: "Enter PIN or signature",
        stage: "PICKUP",
        requirementType: "SIGNATURE_PIN",
        sortOrder: 1,
      },
    });
    await db.evidentiaryRequirementDef.create({
      data: {
        organizationId: org.id,
        templateVersionId: v1.id,
        code: "RECEIPT_PHOTO",
        label: "Receipt Photo",
        instructions: "Upload receipt",
        stage: "DROPOFF",
        requirementType: "PHOTO",
        sortOrder: 2,
      },
    });

    vendorSession = {
      userId: vendorUser.id,
      email: vendorUser.email,
      fullName: vendorUser.fullName,
      platformRole: "USER",
      activeRole: "VENDOR",
      vendorOrgId: org.id,
      vendorOrgRole: "OWNER",
    };
    driverSession = {
      userId: driverUser.id,
      email: driverUser.email,
      fullName: driverUser.fullName,
      platformRole: "USER",
      activeRole: "DRIVER",
    };
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("prevents template bait-and-switch and rejects mismatched snapshot hashes on sign", async () => {
    const c1 = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId: templateV1Id,
        contractorUserId: driverSession.userId,
        title: "Bait-and-Switch Test",
        amountCents: 20_000,
        placeholderValues: {},
      },
      { db }
    );
    const snapBefore = await db.contractSnapshot.findUniqueOrThrow({
      where: { contractId: c1.id },
    });

    // Publish v2 with completely different terms
    const v2 = await db.contractTemplateVersion.create({
      data: {
        templateId,
        versionNumber: 2,
        createdByUserId: vendorSession.userId,
        title: "Charter v2 (Modified)",
        bodyMarkdown: "Completely altered v2 bait-and-switch terms",
        contentHash: hashCanonicalJson({ v: 2 }),
        isPublished: true,
      },
    });
    await db.contractTemplate.update({
      where: { id: templateId },
      data: { activeVersionId: v2.id },
    });

    // Existing v1 contract snapshot remains 100% unchanged
    const snapAfter = await db.contractSnapshot.findUniqueOrThrow({
      where: { contractId: c1.id },
    });
    expect(snapAfter.sha256Hash).toBe(snapBefore.sha256Hash);
    expect(snapAfter.renderedBodyMarkdown).toContain("Original v1 terms");

    // Signing with wrong hash fails
    await expect(
      signContractAsContractor(
        driverSession,
        c1.id,
        {
          expectedVersion: c1.version,
          acceptedSnapshotSha256: "f".repeat(64),
          signerName: "Driver Sec",
        },
        { db }
      )
    ).rejects.toThrow(BusinessRuleError);
  });

  it("enforces Idempotency-Key replay and 409 conflict on payload mismatch", async () => {
    let execCount = 0;
    const run = (payload: { amount: number }) =>
      executeIdempotent(
        {
          scopeKey: "POST:/test:u1",
          idempotencyKey: "idem-key-12345678",
          payload,
          db,
        },
        async () => {
          execCount += 1;
          return { status: 200, body: { ok: true, count: execCount } };
        }
      );

    const first = await run({ amount: 500 });
    const replay = await run({ amount: 500 });
    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.body).toEqual(first.body);
    expect(execCount).toBe(1);

    await expect(run({ amount: 999 })).rejects.toThrow(IdempotencyConflictError);
  });

  it("blocks double-release under concurrent Vendor approval and SLA timeout race", async () => {
    const c = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId: templateV1Id,
        contractorUserId: driverSession.userId,
        title: "Race Condition Test",
        amountCents: 15_000,
        placeholderValues: {},
      },
      { db }
    );
    const snap = await db.contractSnapshot.findUniqueOrThrow({
      where: { contractId: c.id },
    });
    const signed = await signContractAsContractor(
      driverSession,
      c.id,
      {
        expectedVersion: c.version,
        acceptedSnapshotSha256: snap.sha256Hash,
        signerName: "Driver Sec",
      },
      { db }
    );
    const funded = await fundContractEscrow(
      vendorSession,
      c.id,
      { expectedVersion: signed.version },
      { db }
    );

    const items = await db.contractEvidentiaryItem.findMany({
      where: { contractId: c.id },
      orderBy: { sortOrder: "asc" },
    });

    // Test spoofed SVG upload rejected with 415
    await expect(
      uploadEvidenceForItem(
        driverSession,
        c.id,
        {
          evidentiaryItemId: items[1].id,
          file: {
            buffer: Buffer.from("<svg><script>alert(1)</script></svg>"),
            originalName: "fake.jpg",
          },
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 415, code: "INVALID_FILE_SIGNATURE" });

    // Test 5 wrong PIN attempts -> lockout, then passenger signature fallback succeeds
    for (let i = 0; i < 5; i++) {
      await expect(
        uploadEvidenceForItem(
          driverSession,
          c.id,
          { evidentiaryItemId: items[0].id, boardingPin: "000000" },
          { db }
        )
      ).rejects.toThrow(BusinessRuleError);
    }
    await expect(
      uploadEvidenceForItem(
        driverSession,
        c.id,
        { evidentiaryItemId: items[0].id, boardingPin: funded.boardingPin! },
        { db }
      )
    ).rejects.toMatchObject({ code: "BOARDING_PIN_LOCKED" });

    // Passenger signature canvas fallback still works cleanly
    const sigSub = await uploadEvidenceForItem(
      driverSession,
      c.id,
      {
        evidentiaryItemId: items[0].id,
        signatureDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      { db }
    );
    const photoSub = await uploadEvidenceForItem(
      driverSession,
      c.id,
      {
        evidentiaryItemId: items[1].id,
        file: {
          buffer: Buffer.from([
            0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
          ]),
          originalName: "valid.jpg",
        },
      },
      { db }
    );

    const submitted = await submitEvidenceBundle(
      driverSession,
      c.id,
      { expectedVersion: funded.contract.version, attestationStatement: "Attested!" },
      { db }
    );
    await adjudicateEvidenceItem(vendorSession, c.id, { action: "ITEM_APPROVE", submissionId: sigSub.id }, { db });
    await adjudicateEvidenceItem(vendorSession, c.id, { action: "ITEM_APPROVE", submissionId: photoSub.id }, { db });

    // Fire 3 concurrent release attempts (2 vendor accepts + 1 SLA auto-release)
    const results = await Promise.allSettled([
      acceptAndReleaseEscrow(
        vendorSession,
        c.id,
        { expectedVersion: submitted.contract.version },
        { db }
      ),
      acceptAndReleaseEscrow(
        vendorSession,
        c.id,
        { expectedVersion: submitted.contract.version },
        { db }
      ),
      processExpiredReviewTimeouts({ forceContractId: c.id, db }),
    ]);

    const fulfilledReleases = results.filter(
      (r) =>
        r.status === "fulfilled" &&
        ("contract" in r.value ||
          ("releasedIds" in r.value && r.value.releasedIds.includes(c.id)))
    );
    expect(fulfilledReleases.length).toBe(1);

    const escrowAcct = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: escrowHoldingCode(c.id) },
    });
    const payableAcct = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: contractorPayableCode(driverSession.userId) },
    });
    expect(escrowAcct.balanceCents).toBe(0);
    expect(payableAcct.balanceCents).toBe(15_000);
  });

  it("handles funded Mutual Cancel (100% refund) and Late Cancel (25% kill fee split)", async () => {
    const bankBefore = (
      await db.organization.findUniqueOrThrow({ where: { id: orgId } })
    ).demoBankBalanceCents;

    // 1. Funded Mutual Cancel ($100) -> 100% refunded to vendor bank
    const c1 = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId: templateV1Id,
        contractorUserId: driverSession.userId,
        title: "Mutual Cancel Test",
        amountCents: 10_000,
        placeholderValues: {},
      },
      { db }
    );
    const snap1 = await db.contractSnapshot.findUniqueOrThrow({ where: { contractId: c1.id } });
    const s1 = await signContractAsContractor(driverSession, c1.id, { expectedVersion: c1.version, acceptedSnapshotSha256: snap1.sha256Hash, signerName: "D" }, { db });
    const f1 = await fundContractEscrow(vendorSession, c1.id, { expectedVersion: s1.version }, { db });
    const cancelled1 = await cancelContract(vendorSession, c1.id, { expectedVersion: f1.contract.version, mode: "MUTUAL_REFUND" }, { db });
    expect(cancelled1.status).toBe("REFUNDED_TO_VENDOR");

    const bankAfterMutual = (
      await db.organization.findUniqueOrThrow({ where: { id: orgId } })
    ).demoBankBalanceCents;
    expect(bankAfterMutual).toBe(bankBefore);

    // 2. Funded Late Cancel ($200, 25% kill fee -> $50 driver, $150 vendor refund)
    const c2 = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId: templateV1Id,
        contractorUserId: driverSession.userId,
        title: "Late Cancel Test",
        amountCents: 20_000,
        placeholderValues: {},
      },
      { db }
    );
    const snap2 = await db.contractSnapshot.findUniqueOrThrow({ where: { contractId: c2.id } });
    const s2 = await signContractAsContractor(driverSession, c2.id, { expectedVersion: c2.version, acceptedSnapshotSha256: snap2.sha256Hash, signerName: "D" }, { db });
    const f2 = await fundContractEscrow(vendorSession, c2.id, { expectedVersion: s2.version }, { db });
    const cancelled2 = await cancelContract(
      vendorSession,
      c2.id,
      { expectedVersion: f2.contract.version, mode: "LATE_CANCEL_SPLIT", lateCancelFeePercent: 25 },
      { db }
    );
    expect(cancelled2.status).toBe("RESOLVED_SPLIT");

    const bankAfterLate = (
      await db.organization.findUniqueOrThrow({ where: { id: orgId } })
    ).demoBankBalanceCents;
    expect(bankAfterLate).toBe(bankBefore - 5_000);

    const ledgerCheck = await verifyGlobalAccountingIdentity(db);
    expect(ledgerCheck.valid).toBe(true);
  });

  it("exposes clean 501 skeletons for StripeConnectRailProvider and S3StorageProvider", async () => {
    const stripe = new StripeConnectRailProvider();
    await expect(
      stripe.createFundingIntent({
        contractId: "c1",
        vendorOrgId: "o1",
        amountCents: 1000,
        currency: "USD",
        idempotencyKey: "k1",
      })
    ).rejects.toMatchObject({
      statusCode: 501,
      code: "PAYMENT_RAIL_NOT_CONFIGURED",
    });

    const s3 = new S3StorageProvider();
    await expect(s3.headObject("contracts/c1/x.jpg")).rejects.toMatchObject({
      statusCode: 501,
      code: "STORAGE_PROVIDER_NOT_CONFIGURED",
    });
  });
});
