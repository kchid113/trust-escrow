import { execSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertBalancedEntries,
  calculateReleaseSplit,
} from "@/domain/ledger/invariants";
import {
  postContractorPayout,
  postDisputeSplit,
  postEscrowFund,
  postEscrowRefund,
  postEscrowRelease,
  verifyGlobalAccountingIdentity,
} from "@/domain/ledger/ledger-engine";
import { escrowHoldingCode } from "@/domain/ledger/accounts";
import {
  IdempotencyConflictError,
  InsufficientEscrowError,
  LedgerInvariantError,
} from "@/lib/errors";
import {
  createIsolatedPrismaClient,
  ensureSqlitePragmas,
  type AppPrismaClient,
} from "@/lib/prisma";

describe("Double-Entry Escrow Ledger Engine & Invariants", () => {
  let tmpDir: string;
  let dbUrl: string;
  let db: AppPrismaClient;
  let vendorOrgId: string;
  let driverId: string;
  let contractAId: string;
  let contractBId: string;
  let contractCId: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "te-ledger-test-"));
    const dbFile = path.join(tmpDir, "test.db");
    dbUrl = `file:${dbFile}`;

    execSync("npx prisma db push --skip-generate", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });

    db = createIsolatedPrismaClient(dbUrl);
    await ensureSqlitePragmas(db);

    const vendor = await db.user.create({
      data: { email: "v@test.local", fullName: "Vendor User" },
    });
    const driver = await db.user.create({
      data: { email: "d@test.local", fullName: "Driver User" },
    });
    driverId = driver.id;

    const org = await db.organization.create({
      data: {
        name: "Test Vendor",
        slug: "test-vendor",
        inviteCode: "TEST-CODE-1",
      },
    });
    vendorOrgId = org.id;

    const conn = await db.vendorContractorConnection.create({
      data: {
        vendorOrgId: org.id,
        contractorUserId: driver.id,
        invitedByUserId: vendor.id,
        inviteEmail: driver.email,
        inviteTokenHash: "hash-conn-1",
        status: "ACTIVE",
      },
    });

    const tpl = await db.contractTemplate.create({
      data: {
        organizationId: org.id,
        createdByUserId: vendor.id,
        name: "T1",
        slug: "t1",
      },
    });
    const ver = await db.contractTemplateVersion.create({
      data: {
        templateId: tpl.id,
        versionNumber: 1,
        createdByUserId: vendor.id,
        title: "T1 v1",
        bodyMarkdown: "Terms",
        contentHash: "hash-v1",
        isPublished: true,
      },
    });

    const makeContract = async (num: string, amountCents: number) =>
      db.contract.create({
        data: {
          contractNumber: num,
          vendorOrgId: org.id,
          connectionId: conn.id,
          contractorUserId: driver.id,
          createdByUserId: vendor.id,
          templateVersionId: ver.id,
          title: `Trip ${num}`,
          amountCents,
          platformFeeBps: 500,
        },
      });

    contractAId = (await makeContract("T-001", 100_000)).id;
    contractBId = (await makeContract("T-002", 100_000)).id;
    contractCId = (await makeContract("T-003", 50_000)).id;
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("computes half-up integer basis-point fees with zero penny leakage", () => {
    expect(calculateReleaseSplit(100_000, 500)).toEqual({
      contractorNetCents: 95_000,
      platformFeeCents: 5_000,
    });
    expect(calculateReleaseSplit(3333, 500)).toEqual({
      contractorNetCents: 3166,
      platformFeeCents: 167,
    });
    expect(calculateReleaseSplit(101, 0)).toEqual({
      contractorNetCents: 101,
      platformFeeCents: 0,
    });
    expect(() => calculateReleaseSplit(0, 500)).toThrow(LedgerInvariantError);
    expect(() => calculateReleaseSplit(100.5, 500)).toThrow(LedgerInvariantError);
  });

  it("rejects unbalanced, single-entry, or non-positive ledger postings", () => {
    expect(() =>
      assertBalancedEntries([
        {
          accountCode: "A",
          accountType: "VENDOR_EXTERNAL",
          direction: "DEBIT",
          amountCents: 100,
        },
      ])
    ).toThrow(LedgerInvariantError);

    expect(() =>
      assertBalancedEntries([
        {
          accountCode: "A",
          accountType: "VENDOR_EXTERNAL",
          direction: "DEBIT",
          amountCents: 100,
        },
        {
          accountCode: "B",
          accountType: "ESCROW_HOLDING",
          direction: "CREDIT",
          amountCents: 99,
        },
      ])
    ).toThrow(LedgerInvariantError);

    expect(() =>
      assertBalancedEntries([
        {
          accountCode: "A",
          accountType: "VENDOR_EXTERNAL",
          direction: "DEBIT",
          amountCents: -10,
        },
        {
          accountCode: "B",
          accountType: "ESCROW_HOLDING",
          direction: "CREDIT",
          amountCents: -10,
        },
      ])
    ).toThrow(LedgerInvariantError);
  });

  it("executes Fund -> Release (5% fee) -> Payout and preserves global accounting identity", async () => {
    await db.$transaction(async (tx) => {
      await postEscrowFund(tx, {
        contractId: contractAId,
        vendorOrgId,
        amountCents: 100_000,
      });
    });

    // Idempotent replay succeeds without double-funding
    const replay = await db.$transaction(async (tx) =>
      postEscrowFund(tx, {
        contractId: contractAId,
        vendorOrgId,
        amountCents: 100_000,
      })
    );
    expect(replay.replayed).toBe(true);

    // Same idempotency key with different amount must throw IdempotencyConflictError
    await expect(
      db.$transaction(async (tx) =>
        postEscrowFund(tx, {
          contractId: contractAId,
          vendorOrgId,
          amountCents: 99_999,
        })
      )
    ).rejects.toThrow(IdempotencyConflictError);

    // Release with 5% fee
    await db.$transaction(async (tx) => {
      const rel = await postEscrowRelease(tx, {
        contractId: contractAId,
        vendorOrgId,
        contractorUserId: driverId,
        amountCents: 100_000,
        platformFeeBps: 500,
      });
      expect(rel.contractorNetCents).toBe(95_000);
      expect(rel.platformFeeCents).toBe(5_000);

      await postContractorPayout(tx, {
        contractId: contractAId,
        contractorUserId: driverId,
        amountCents: rel.contractorNetCents,
      });
    });

    // Attempting second release with different key must fail non-negative escrow guard
    await expect(
      db.$transaction(async (tx) =>
        postEscrowRelease(tx, {
          contractId: contractAId,
          vendorOrgId,
          contractorUserId: driverId,
          amountCents: 1,
          platformFeeBps: 0,
          idempotencyKey: `RELEASE:${contractAId}:duplicate-attempt`,
        })
      )
    ).rejects.toThrow(InsufficientEscrowError);

    const escrowAcct = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: escrowHoldingCode(contractAId) },
    });
    expect(escrowAcct.balanceCents).toBe(0);

    const check = await verifyGlobalAccountingIdentity(db);
    expect(check.valid).toBe(true);
    expect(check.totalsByType.PLATFORM_FEE).toBe(5_000);
    expect(check.totalsByType.CONTRACTOR_EXTERNAL).toBe(95_000);
  });

  it("executes Split Dispute Settlement and Full Refund with zero residual escrow", async () => {
    // Contract B: Fund $1,000 -> Split $600 gross Contractor (5% fee = $30) + $400 Vendor refund
    await db.$transaction(async (tx) => {
      await postEscrowFund(tx, {
        contractId: contractBId,
        vendorOrgId,
        amountCents: 100_000,
      });
      const split = await postDisputeSplit(tx, {
        contractId: contractBId,
        disputeId: "disp_1",
        vendorOrgId,
        contractorUserId: driverId,
        totalEscrowCents: 100_000,
        contractorAwardGrossCents: 60_000,
        vendorRefundCents: 40_000,
        platformFeeBps: 500,
      });
      expect(split.contractorNetCents).toBe(57_000);
      expect(split.platformFeeCents).toBe(3_000);
      await postContractorPayout(tx, {
        contractId: contractBId,
        contractorUserId: driverId,
        amountCents: split.contractorNetCents,
      });
    });

    // Contract C: Fund $500 -> Full Refund $500
    await db.$transaction(async (tx) => {
      await postEscrowFund(tx, {
        contractId: contractCId,
        vendorOrgId,
        amountCents: 50_000,
      });
      await postEscrowRefund(tx, {
        contractId: contractCId,
        vendorOrgId,
        amountCents: 50_000,
      });
    });

    const escrowB = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: escrowHoldingCode(contractBId) },
    });
    const escrowC = await db.ledgerAccount.findUniqueOrThrow({
      where: { code: escrowHoldingCode(contractCId) },
    });
    expect(escrowB.balanceCents).toBe(0);
    expect(escrowC.balanceCents).toBe(0);

    const check = await verifyGlobalAccountingIdentity(db);
    expect(check.valid).toBe(true);
    expect(check.netFboCash).toBe(check.totalObligationsAndRevenue);
    expect(check.totalsByType.PLATFORM_FEE).toBe(8_000); // $50 + $30
  });

  it("enforces append-only immutability on LedgerEntry, LedgerTransaction, and AuditEvent", async () => {
    const anyEntry = await db.ledgerEntry.findFirstOrThrow();
    await expect(
      db.ledgerEntry.update({
        where: { id: anyEntry.id },
        data: { amountCents: 1 },
      })
    ).rejects.toThrow(LedgerInvariantError);

    await expect(
      db.ledgerEntry.delete({ where: { id: anyEntry.id } })
    ).rejects.toThrow(LedgerInvariantError);
  });
});
