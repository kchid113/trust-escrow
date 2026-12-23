import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  generateBoardingPin,
  hashPassword,
  verifyBoardingPin,
  verifyPassword,
} from "@/security/crypto";
import {
  isDemoSwitcherEnabled,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "@/security/auth";
import { authorizeContractAction } from "@/security/rbac";
import { ForbiddenError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { verifyContractAuditChain } from "@/domain/services/audit.service";
import { verifyGlobalAccountingIdentity } from "@/domain/ledger/ledger-engine";

describe("Security Primitives, RBAC & Seeded DB Integrity", () => {
  it("produces deterministic canonical JSON regardless of object key order", () => {
    const a = canonicalJson({ b: 2, a: { z: 1, y: 2 } });
    const b = canonicalJson({ a: { y: 2, z: 1 }, b: 2 });
    expect(a).toBe(b);
  });

  it("hashes and verifies passwords and 6-digit boarding PINs in constant time", () => {
    const pwHash = hashPassword("demo1234");
    expect(verifyPassword("demo1234", pwHash)).toBe(true);
    expect(verifyPassword("wrong-pw", pwHash)).toBe(false);

    const { pin, pinHash, pinSalt } = generateBoardingPin();
    expect(pin).toMatch(/^\d{6}$/);
    expect(verifyBoardingPin(pin, pinHash, pinSalt)).toBe(true);
    expect(verifyBoardingPin("000000", pinHash, pinSalt)).toBe(pin === "000000");
  });

  it("signs and verifies JWT session tokens and hard-disables demo switcher in production", async () => {
    const session: SessionPayload = {
      userId: "user_1",
      email: "sarah@metroexec.com",
      fullName: "Sarah Chen",
      platformRole: "USER",
      activeRole: "VENDOR",
      vendorOrgId: "org_1",
      vendorOrgRole: "OWNER",
    };

    const token = await signSessionToken(session);
    const decoded = await verifySessionToken(token);
    expect(decoded.userId).toBe(session.userId);
    expect(decoded.vendorOrgId).toBe("org_1");

    const prevNodeEnv = process.env.NODE_ENV;
    const prevDemo = process.env.ENABLE_DEMO_SWITCHER;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.ENABLE_DEMO_SWITCHER = "true";
      expect(isDemoSwitcherEnabled()).toBe(false);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      process.env.ENABLE_DEMO_SWITCHER = prevDemo;
    }
  });

  it("enforces resource-level RBAC and arbiter conflict-of-interest checks", () => {
    const contract = {
      id: "ctr_1",
      vendorOrgId: "org_metro",
      contractorUserId: "driver_marcus",
    };

    const otherVendor: SessionPayload = {
      userId: "user_other",
      email: "v2@other.test",
      fullName: "Other Vendor",
      platformRole: "USER",
      activeRole: "VENDOR",
      vendorOrgId: "org_competitor",
      vendorOrgRole: "OWNER",
    };

    const marcus: SessionPayload = {
      userId: "driver_marcus",
      email: "marcus@driver.test",
      fullName: "Marcus Vance",
      platformRole: "USER",
      activeRole: "DRIVER",
    };

    const neutralArbiter: SessionPayload = {
      userId: "arbiter_devon",
      email: "arbiter@trustescrow.test",
      fullName: "Devon Park",
      platformRole: "ARBITER",
      activeRole: "ARBITER",
    };

    const conflictedArbiter: SessionPayload = {
      ...neutralArbiter,
      userId: "driver_marcus",
    };

    // Cross-tenant IDOR blocked
    expect(() => authorizeContractAction(otherVendor, "READ", contract)).toThrow(
      ForbiddenError
    );

    // Driver cannot approve own evidence or resolve disputes
    expect(() =>
      authorizeContractAction(marcus, "REVIEW_EVIDENCE", contract)
    ).toThrow(ForbiddenError);
    expect(() =>
      authorizeContractAction(marcus, "RESOLVE_DISPUTE", contract)
    ).toThrow(ForbiddenError);

    // Neutral arbiter allowed; conflicted arbiter blocked
    expect(() =>
      authorizeContractAction(neutralArbiter, "RESOLVE_DISPUTE", contract)
    ).not.toThrow();
    expect(() =>
      authorizeContractAction(conflictedArbiter, "RESOLVE_DISPUTE", contract)
    ).toThrow(ForbiddenError);
  });

  it("confirms all 6 seeded MetroExec contracts pass hash-chain and global ledger verification", async () => {
    const contracts = await prisma.contract.findMany({
      orderBy: { contractNumber: "asc" },
    });
    expect(contracts.map((c) => c.contractNumber)).toEqual([
      "MX-1001",
      "MX-1002",
      "MX-1003",
      "MX-1004",
      "MX-1005",
      "MX-1006",
    ]);

    for (const c of contracts) {
      const chain = await verifyContractAuditChain(prisma, c.id);
      expect(chain.valid).toBe(true);
      expect(chain.checkedEvents).toBeGreaterThanOrEqual(1);
    }

    const ledgerCheck = await verifyGlobalAccountingIdentity(prisma, "USD");
    expect(ledgerCheck.valid).toBe(true);
  });
});
