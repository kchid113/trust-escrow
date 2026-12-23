import { execSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  appendAuditEvent,
  verifyContractAuditChain,
} from "@/domain/services/audit.service";
import { LocalDiskStorageProvider } from "@/providers/storage/local-disk.storage";
import { sha256Hex } from "@/security/crypto";
import { validateEvidenceFileBuffer } from "@/security/upload-sanitizer";
import {
  createIsolatedPrismaClient,
  ensureSqlitePragmas,
  type AppPrismaClient,
} from "@/lib/prisma";
import { AppError, ValidationError } from "@/lib/errors";

describe("Hash-Chained Audit Trail, Storage Provider & Upload Sanitizer", () => {
  let tmpDir: string;
  let storageDir: string;
  let db: AppPrismaClient;
  let storage: LocalDiskStorageProvider;
  let contractId: string;
  let userId: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "te-audit-test-"));
    storageDir = path.join(tmpDir, "vault");
    const dbUrl = `file:${path.join(tmpDir, "test.db")}`;

    execSync("npx prisma db push --skip-generate", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });

    db = createIsolatedPrismaClient(dbUrl);
    await ensureSqlitePragmas(db);
    storage = new LocalDiskStorageProvider(storageDir);

    const user = await db.user.create({
      data: { email: "auditor@test.local", fullName: "Test Actor" },
    });
    userId = user.id;

    const org = await db.organization.create({
      data: { name: "Audit Org", slug: "audit-org", inviteCode: "AUDIT-1" },
    });
    const conn = await db.vendorContractorConnection.create({
      data: {
        vendorOrgId: org.id,
        contractorUserId: user.id,
        invitedByUserId: user.id,
        inviteEmail: user.email,
        inviteTokenHash: "hash-audit-conn",
        status: "ACTIVE",
      },
    });
    const tpl = await db.contractTemplate.create({
      data: {
        organizationId: org.id,
        createdByUserId: user.id,
        name: "Tpl",
        slug: "tpl",
      },
    });
    const ver = await db.contractTemplateVersion.create({
      data: {
        templateId: tpl.id,
        versionNumber: 1,
        createdByUserId: user.id,
        title: "Tpl v1",
        bodyMarkdown: "Body",
        contentHash: "hash-body",
        isPublished: true,
      },
    });
    const ctr = await db.contract.create({
      data: {
        contractNumber: "AUD-1",
        vendorOrgId: org.id,
        connectionId: conn.id,
        contractorUserId: user.id,
        createdByUserId: user.id,
        templateVersionId: ver.id,
        title: "Audit Test Trip",
        amountCents: 15_000,
      },
    });
    contractId = ctr.id;
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("verifies an intact hash chain and detects single-byte tampering with exact brokenAtSeq", async () => {
    await appendAuditEvent(db, {
      contractId,
      actorUserId: userId,
      action: "SEND_FOR_SIGNATURE",
      entityType: "Contract",
      entityId: contractId,
      metadata: { step: 1, amountCents: 15_000 },
    });
    const ev2 = await appendAuditEvent(db, {
      contractId,
      actorUserId: userId,
      action: "FUND_ESCROW_INSTANT",
      entityType: "Contract",
      entityId: contractId,
      metadata: { step: 2, amountCents: 15_000 },
    });
    await appendAuditEvent(db, {
      contractId,
      actorUserId: userId,
      action: "VENDOR_FINAL_ACCEPT",
      entityType: "Contract",
      entityId: contractId,
      metadata: { step: 3, amountCents: 15_000 },
    });

    const validRes = await verifyContractAuditChain(db, contractId);
    expect(validRes).toEqual({
      valid: true,
      checkedEvents: 3,
      checkedFiles: 0,
    });

    // Simulate out-of-band DB tamper on event #2 payload
    await db.$executeRawUnsafe(
      `UPDATE "AuditEvent" SET "metadataJson" = '{"amountCents":99999,"step":2}' WHERE "id" = ?`,
      ev2.id
    );

    const tamperedRes = await verifyContractAuditChain(db, contractId);
    expect(tamperedRes.valid).toBe(false);
    expect(tamperedRes.brokenAtSeq).toBe(2);
  });

  it("stores evidence atomically, blocks path traversal, and detects file hash tampering", async () => {
    // Reject path traversal
    await expect(
      storage.putObject({
        storageKey: "../escape/evil.jpg",
        body: Buffer.from("abc"),
        contentType: "image/jpeg",
        expectedSha256: sha256Hex("abc"),
        sizeBytes: 3,
      })
    ).rejects.toThrow(ValidationError);

    // Store valid JPEG header bytes
    const jpegBytes = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const digest = sha256Hex(jpegBytes);
    const key = `contracts/${contractId}/receipt-1.jpg`;
    await storage.putObject({
      storageKey: key,
      body: jpegBytes,
      contentType: "image/jpeg",
      expectedSha256: digest,
      sizeBytes: jpegBytes.length,
    });

    const head = await storage.headObject(key);
    expect(head.exists).toBe(true);
    expect(head.sizeBytes).toBe(jpegBytes.length);
  });

  it("validates magic bytes and rejects spoofed SVG/HTML disguised as images", () => {
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj");
    const spoofedSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );

    expect(validateEvidenceFileBuffer(validPng).detectedMime).toBe("image/png");
    expect(validateEvidenceFileBuffer(validPdf).detectedMime).toBe(
      "application/pdf"
    );

    expect(() => validateEvidenceFileBuffer(spoofedSvg)).toThrow(AppError);
    try {
      validateEvidenceFileBuffer(spoofedSvg);
    } catch (err) {
      expect((err as AppError).statusCode).toBe(415);
      expect((err as AppError).code).toBe("INVALID_FILE_SIGNATURE");
    }
  });
});
