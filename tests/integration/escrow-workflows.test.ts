import { execSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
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
  requestEvidenceRevision,
} from "@/domain/services/review.service";
import {
  openContractDispute,
  resolveDisputeAsArbiter,
} from "@/domain/services/dispute.service";
import {
  topUpVendorDemoBank,
  withdrawDriverPayableToBank,
} from "@/domain/services/wallet.service";
import { verifyContractAuditChain } from "@/domain/services/audit.service";
import { verifyGlobalAccountingIdentity } from "@/domain/ledger/ledger-engine";
import { escrowHoldingCode } from "@/domain/ledger/accounts";
import {
  createIsolatedPrismaClient,
  ensureSqlitePragmas,
  type AppPrismaClient,
} from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";
import { hashCanonicalJson, sha256Hex } from "@/security/crypto";

describe("End-to-End Escrow Service Workflows (Integration)", () => {
  let tmpDir: string;
  let db: AppPrismaClient;
  let vendorSession: SessionPayload;
  let driverSession: SessionPayload;
  let arbiterSession: SessionPayload;
  let templateVersionId: string;

  const sampleJpeg = (tag: string) =>
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.from(tag),
      Buffer.from([0xff, 0xd9]),
    ]);

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "te-int-test-"));
    const dbUrl = `file:${path.join(tmpDir, "int.db")}`;
    process.env.STORAGE_ROOT = path.join(tmpDir, "storage");

    execSync("npx prisma db push --skip-generate", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });

    db = createIsolatedPrismaClient(dbUrl);
    await ensureSqlitePragmas(db);

    const vendorUser = await db.user.create({
      data: { email: "sarah@int.test", fullName: "Sarah Vendor" },
    });
    const driverUser = await db.user.create({
      data: { email: "marcus@int.test", fullName: "Marcus Driver" },
    });
    const arbiterUser = await db.user.create({
      data: {
        email: "devon@int.test",
        fullName: "Devon Arbiter",
        platformRole: "ARBITER",
      },
    });

    const org = await db.organization.create({
      data: {
        name: "MetroExec Int",
        slug: "metroexec-int",
        inviteCode: "INT-VIP-1",
        demoBankBalanceCents: 100_000,
      },
    });
    await db.organizationMember.create({
      data: { organizationId: org.id, userId: vendorUser.id, role: "OWNER" },
    });
    await db.vendorContractorConnection.create({
      data: {
        vendorOrgId: org.id,
        contractorUserId: driverUser.id,
        invitedByUserId: vendorUser.id,
        inviteEmail: driverUser.email,
        inviteTokenHash: sha256Hex("int-conn-1"),
        status: "ACTIVE",
        payoutOnboardingStatus: "VERIFIED",
      },
    });

    const tpl = await db.contractTemplate.create({
      data: {
        organizationId: org.id,
        createdByUserId: vendorUser.id,
        name: "VIP Charter",
        slug: "vip-charter",
      },
    });
    const ver = await db.contractTemplateVersion.create({
      data: {
        templateId: tpl.id,
        versionNumber: 1,
        createdByUserId: vendorUser.id,
        title: "VIP Charter v1",
        bodyMarkdown: "Trip {{trip_code}} for {{fare_amount}}",
        contentHash: hashCanonicalJson({ v: 1 }),
        isPublished: true,
      },
    });
    templateVersionId = ver.id;

    const defs = [
      { code: "PICKUP_GPS", label: "Pickup GPS", instructions: "GPS", stage: "PICKUP", requirementType: "GPS_TIMESTAMP", sortOrder: 1 },
      { code: "BOARDING_PIN", label: "Boarding PIN", instructions: "PIN", stage: "PICKUP", requirementType: "SIGNATURE_PIN", sortOrder: 2 },
      { code: "DROPOFF_PHOTO", label: "Receipt Photo", instructions: "Photo", stage: "DROPOFF", requirementType: "PHOTO", sortOrder: 3 },
      { code: "ATTEST", label: "Attestation", instructions: "Confirm", stage: "POST_TRIP", requirementType: "ATTESTATION", sortOrder: 4 },
    ];
    for (const d of defs) {
      await db.evidentiaryRequirementDef.create({
        data: { organizationId: org.id, templateVersionId: ver.id, ...d },
      });
    }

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
    arbiterSession = {
      userId: arbiterUser.id,
      email: arbiterUser.email,
      fullName: arbiterUser.fullName,
      platformRole: "ARBITER",
      activeRole: "ARBITER",
    };
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("runs the complete golden path: top-up -> create -> sign -> fund -> 4 proofs -> dual accept -> withdraw", async () => {
    const topup = await topUpVendorDemoBank(vendorSession, 100_000, db);
    expect(topup.demoBankBalanceCents).toBe(200_000);

    const created = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId,
        contractorUserId: driverSession.userId,
        title: "JFK -> Plaza",
        amountCents: 26_000,
        placeholderValues: { pickup_location: "JFK", dropoff_location: "Plaza" },
        jobMetadata: { pickupLatLng: { lat: 40.6413, lng: -73.7781 } },
      },
      { db }
    );
    expect(created.status).toBe("PENDING_CONTRACTOR_SIGNATURE");

    const snap = await db.contractSnapshot.findUniqueOrThrow({
      where: { contractId: created.id },
    });

    const signed = await signContractAsContractor(
      driverSession,
      created.id,
      {
        expectedVersion: created.version,
        acceptedSnapshotSha256: snap.sha256Hash,
        signerName: "Marcus Driver",
      },
      { db }
    );
    expect(signed.status).toBe("AWAITING_FUNDING");

    const funded = await fundContractEscrow(
      vendorSession,
      created.id,
      { expectedVersion: signed.version },
      { db }
    );
    expect(funded.contract.status).toBe("ACTIVE_FUNDED");
    expect(funded.boardingPin).toMatch(/^\d{6}$/);

    const items = await db.contractEvidentiaryItem.findMany({
      where: { contractId: created.id },
      orderBy: { sortOrder: "asc" },
    });

    const s1 = await uploadEvidenceForItem(
      driverSession,
      created.id,
      { evidentiaryItemId: items[0].id, latitude: 40.6413, longitude: -73.7781 },
      { db }
    );
    const s2 = await uploadEvidenceForItem(
      driverSession,
      created.id,
      { evidentiaryItemId: items[1].id, boardingPin: funded.boardingPin! },
      { db }
    );
    const s3 = await uploadEvidenceForItem(
      driverSession,
      created.id,
      {
        evidentiaryItemId: items[2].id,
        file: { buffer: sampleJpeg("unique-receipt-1"), originalName: "r1.jpg" },
      },
      { db }
    );
    const s4 = await uploadEvidenceForItem(
      driverSession,
      created.id,
      { evidentiaryItemId: items[3].id, attestationAccepted: true },
      { db }
    );

    const submitted = await submitEvidenceBundle(
      driverSession,
      created.id,
      {
        expectedVersion: funded.contract.version,
        attestationStatement: "Trip completed safely and evidence is authentic.",
      },
      { db }
    );
    expect(submitted.contract.status).toBe("EVIDENCE_SUBMITTED");

    for (const sub of [s1, s2, s3, s4]) {
      await adjudicateEvidenceItem(
        vendorSession,
        created.id,
        { action: "ITEM_APPROVE", submissionId: sub.id },
        { db }
      );
    }

    const released = await acceptAndReleaseEscrow(
      vendorSession,
      created.id,
      {
        expectedVersion: submitted.contract.version,
        acceptedEvidenceBundleHash: submitted.evidenceBundleHash,
      },
      { db }
    );
    expect(released.contract.status).toBe("COMPLETED_RELEASED");

    const escrowAcct = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: escrowHoldingCode(created.id) },
    });
    expect(escrowAcct.balanceCents).toBe(0);

    // Driver withdraws released payable to fake local bank
    const withdrawal = await withdrawDriverPayableToBank(driverSession, undefined, db);
    expect(withdrawal.withdrawnCents).toBe(26_000);
    expect(withdrawal.demoBankBalanceCents).toBe(26_000);
    expect(withdrawal.availablePayableCents).toBe(0);

    // Verify audit chain & global ledger identity
    const chain = await verifyContractAuditChain(db, created.id);
    expect(chain.valid).toBe(true);
    const ledger = await verifyGlobalAccountingIdentity(db);
    expect(ledger.valid).toBe(true);
  });

  it("handles revision loop, cross-contract duplicate detection, SLA timeout, and arbiter split", async () => {
    // Contract 2: Revision loop + Duplicate photo flag + SLA Auto-Release
    const c2 = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId,
        contractorUserId: driverSession.userId,
        title: "EWR -> Greenwich",
        amountCents: 30_000,
        placeholderValues: {},
      },
      { db }
    );
    const snap2 = await db.contractSnapshot.findUniqueOrThrow({
      where: { contractId: c2.id },
    });
    const s2 = await signContractAsContractor(
      driverSession,
      c2.id,
      {
        expectedVersion: c2.version,
        acceptedSnapshotSha256: snap2.sha256Hash,
        signerName: "Marcus Driver",
      },
      { db }
    );
    const f2 = await fundContractEscrow(
      vendorSession,
      c2.id,
      { expectedVersion: s2.version },
      { db }
    );
    const items2 = await db.contractEvidentiaryItem.findMany({
      where: { contractId: c2.id },
      orderBy: { sortOrder: "asc" },
    });

    const p1 = await uploadEvidenceForItem(driverSession, c2.id, { evidentiaryItemId: items2[0].id, latitude: 40.68, longitude: -74.17 }, { db });
    const p2 = await uploadEvidenceForItem(driverSession, c2.id, { evidentiaryItemId: items2[1].id, boardingPin: f2.boardingPin! }, { db });
    // Re-use EXACT same bytes as Contract 1 -> must flag DUPLICATE_ARTIFACT_CROSS_CONTRACT
    const p3 = await uploadEvidenceForItem(
      driverSession,
      c2.id,
      {
        evidentiaryItemId: items2[2].id,
        file: { buffer: sampleJpeg("unique-receipt-1"), originalName: "reused.jpg" },
      },
      { db }
    );
    expect(JSON.parse(p3.integrityFlagsJson)).toContain(
      "DUPLICATE_ARTIFACT_CROSS_CONTRACT"
    );
    const p4 = await uploadEvidenceForItem(driverSession, c2.id, { evidentiaryItemId: items2[3].id, attestationAccepted: true }, { db });

    const sub2 = await submitEvidenceBundle(
      driverSession,
      c2.id,
      { expectedVersion: f2.contract.version, attestationStatement: "Attested round 1" },
      { db }
    );

    // Vendor approves 3 items, flags reused photo, requests revision
    for (const ok of [p1, p2, p4]) {
      await adjudicateEvidenceItem(vendorSession, c2.id, { action: "ITEM_APPROVE", submissionId: ok.id }, { db });
    }
    await adjudicateEvidenceItem(
      vendorSession,
      c2.id,
      {
        action: "ITEM_FLAG",
        submissionId: p3.id,
        reasonCode: "SUSPECTED_FRAUD",
        reviewNote: "Photo matches previous trip; upload original receipt.",
      },
      { db }
    );
    const rev = await requestEvidenceRevision(
      vendorSession,
      c2.id,
      { expectedVersion: sub2.contract.version, reasonSummary: "Upload fresh receipt photo" },
      { db }
    );
    expect(rev.contract.status).toBe("REVISION_REQUESTED");

    // Driver uploads fresh v2 receipt and resubmits
    await uploadEvidenceForItem(
      driverSession,
      c2.id,
      {
        evidentiaryItemId: items2[2].id,
        file: { buffer: sampleJpeg("fresh-v2-receipt"), originalName: "r2-v2.jpg" },
      },
      { db }
    );
    const resub2 = await submitEvidenceBundle(
      driverSession,
      c2.id,
      { expectedVersion: rev.contract.version, attestationStatement: "Uploaded original v2 receipt." },
      { db }
    );
    expect(resub2.contract.status).toBe("EVIDENCE_SUBMITTED");
    expect(resub2.contract.currentSubmissionRound).toBe(2);

    // Simulate SLA Timeout Auto-Release (vendor ghosts)
    const slaRes = await processExpiredReviewTimeouts({
      forceContractId: c2.id,
      db,
    });
    expect(slaRes.releasedIds).toContain(c2.id);

    // Contract 3: Dispute + Arbiter Split Settlement ($250 driver / $40 vendor)
    const c3 = await createContractFromTemplate(
      vendorSession,
      {
        templateVersionId,
        contractorUserId: driverSession.userId,
        title: "TEB -> Wall St",
        amountCents: 29_000,
        placeholderValues: {},
      },
      { db }
    );
    const snap3 = await db.contractSnapshot.findUniqueOrThrow({ where: { contractId: c3.id } });
    const s3 = await signContractAsContractor(driverSession, c3.id, { expectedVersion: c3.version, acceptedSnapshotSha256: snap3.sha256Hash, signerName: "Marcus Driver" }, { db });
    const f3 = await fundContractEscrow(vendorSession, c3.id, { expectedVersion: s3.version }, { db });

    const opened = await openContractDispute(
      driverSession,
      c3.id,
      {
        expectedVersion: f3.contract.version,
        reasonCode: "WRONG_LOCATION_OR_TIME",
        description: "FBO tarmac security hold delayed pickup by 28 minutes.",
      },
      { db }
    );
    expect(opened.contract.status).toBe("DISPUTED");

    const resolved = await resolveDisputeAsArbiter(
      arbiterSession,
      opened.dispute.id,
      {
        expectedVersion: opened.contract.version,
        resolutionType: "SPLIT",
        contractorAwardGrossCents: 25_000,
        vendorRefundCents: 4_000,
        resolutionSummary: "Awarding $250 to driver and $40 partial credit to vendor.",
      },
      { db }
    );
    expect(resolved.contract.status).toBe("RESOLVED_SPLIT");

    const escrow3 = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: escrowHoldingCode(c3.id) },
    });
    expect(escrow3.balanceCents).toBe(0);

    const ledgerCheck = await verifyGlobalAccountingIdentity(db);
    expect(ledgerCheck.valid).toBe(true);
  });
});
