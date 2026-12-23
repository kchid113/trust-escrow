import {
  IdempotencyConflictError,
  LedgerInvariantError,
  VersionConflictError,
} from "@/lib/errors";
import {
  isPrismaUniqueConstraintError,
  type AppPrismaClient,
  type PrismaTxClient,
} from "@/lib/prisma";
import {
  ACCOUNT_NORMAL_BALANCE,
  contractorExternalCode,
  contractorPayableCode,
  escrowHoldingCode,
  platformFeeCode,
  vendorExternalCode,
  type EntryDirection,
  type LedgerAccountType,
} from "./accounts";
import {
  assertBalancedEntries,
  calculateReleaseSplit,
  computeNewAccountBalance,
  type ProposedLedgerEntry,
} from "./invariants";

export type LedgerTxType =
  | "ESCROW_FUND"
  | "ESCROW_RELEASE"
  | "ESCROW_REFUND"
  | "DISPUTE_SPLIT"
  | "CONTRACTOR_PAYOUT"
  | "PAYOUT_REVERSAL";

export interface PostLedgerTxInput {
  idempotencyKey: string;
  transactionType: LedgerTxType;
  currency?: string;
  contractId?: string | null;
  description: string;
  metadata?: Record<string, unknown>;
  reversesTransactionId?: string | null;
  entries: ProposedLedgerEntry[];
}

/**
 * Atomically posts an immutable, balanced double-entry LedgerTransaction inside an existing Prisma transaction.
 * - Deterministic idempotency replay (conflicts if entry totals/structure differ)
 * - Deterministic sorted account ordering (`code ASC`) to prevent deadlocks
 * - Optimistic concurrency lock on every touched LedgerAccount
 */
export async function postLedgerTransaction(
  tx: PrismaTxClient,
  input: PostLedgerTxInput
) {
  const currency = input.currency ?? "USD";
  const { totalCents } = assertBalancedEntries(input.entries);

  // Check idempotent replay first
  const existing = await tx.ledgerTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { entries: { include: { account: true } } },
  });

  if (existing) {
    const existingDebitSum = existing.entries
      .filter((e) => e.direction === "DEBIT")
      .reduce((acc, e) => acc + e.amountCents, 0);
    if (
      existing.transactionType !== input.transactionType ||
      existingDebitSum !== totalCents ||
      existing.entries.length !== input.entries.length
    ) {
      throw new IdempotencyConflictError(
        input.idempotencyKey,
        `Ledger idempotency key "${input.idempotencyKey}" already posted with different amounts or type`
      );
    }
    return { transaction: existing, replayed: true };
  }

  // Group entries by sorted unique account code for deterministic lock ordering
  const uniqueAccountsMap = new Map<string, ProposedLedgerEntry>();
  for (const entry of input.entries) {
    if (!uniqueAccountsMap.has(entry.accountCode)) {
      uniqueAccountsMap.set(entry.accountCode, entry);
    }
  }
  const sortedCodes = Array.from(uniqueAccountsMap.keys()).sort();

  // Ensure every referenced LedgerAccount exists
  const loadedAccounts = new Map<
    string,
    {
      id: string;
      code: string;
      accountType: LedgerAccountType;
      normalBalance: EntryDirection;
      balanceCents: number;
      version: number;
    }
  >();

  for (const code of sortedCodes) {
    const template = uniqueAccountsMap.get(code)!;
    const normalBalance = ACCOUNT_NORMAL_BALANCE[template.accountType];

    let acct = await tx.ledgerAccount.findUnique({ where: { code } });
    if (!acct) {
      try {
        acct = await tx.ledgerAccount.create({
          data: {
            code,
            accountType: template.accountType,
            normalBalance,
            currency,
            organizationId: template.organizationId ?? null,
            ownerUserId: template.ownerUserId ?? null,
            contractId: template.contractId ?? null,
            balanceCents: 0,
            version: 1,
          },
        });
      } catch (err) {
        if (isPrismaUniqueConstraintError(err, "code")) {
          acct = await tx.ledgerAccount.findUniqueOrThrow({ where: { code } });
        } else {
          throw err;
        }
      }
    }

    loadedAccounts.set(code, {
      id: acct.id,
      code: acct.code,
      accountType: acct.accountType as LedgerAccountType,
      normalBalance: acct.normalBalance as EntryDirection,
      balanceCents: acct.balanceCents,
      version: acct.version,
    });
  }

  // Compute net balance changes per account (preserving non-negative invariants)
  const nextBalances = new Map<string, number>();
  for (const code of sortedCodes) {
    nextBalances.set(code, loadedAccounts.get(code)!.balanceCents);
  }
  for (const entry of input.entries) {
    const acct = loadedAccounts.get(entry.accountCode)!;
    const runningBalance = nextBalances.get(entry.accountCode)!;
    const updatedBalance = computeNewAccountBalance({
      accountCode: acct.code,
      accountType: acct.accountType,
      normalBalance: acct.normalBalance,
      currentBalanceCents: runningBalance,
      direction: entry.direction,
      amountCents: entry.amountCents,
    });
    nextBalances.set(entry.accountCode, updatedBalance);
  }

  // Create immutable transaction header + entries
  const transaction = await tx.ledgerTransaction.create({
    data: {
      idempotencyKey: input.idempotencyKey,
      transactionType: input.transactionType,
      status: "POSTED",
      currency,
      contractId: input.contractId ?? null,
      description: input.description,
      metadataJson: JSON.stringify(input.metadata ?? {}),
      reversesTransactionId: input.reversesTransactionId ?? null,
      entries: {
        create: input.entries.map((entry) => ({
          accountId: loadedAccounts.get(entry.accountCode)!.id,
          direction: entry.direction,
          amountCents: entry.amountCents,
        })),
      },
    },
    include: { entries: { include: { account: true } } },
  });

  // Update cached account balances with optimistic concurrency checks in deterministic sorted order
  for (const code of sortedCodes) {
    const acct = loadedAccounts.get(code)!;
    const nextBalanceCents = nextBalances.get(code)!;
    const result = await tx.ledgerAccount.updateMany({
      where: { id: acct.id, version: acct.version },
      data: {
        balanceCents: nextBalanceCents,
        version: { increment: 1 },
      },
    });
    if (result.count !== 1) {
      throw new VersionConflictError(`LedgerAccount(${acct.code})`, acct.version);
    }
  }

  return { transaction, replayed: false };
}

export async function postEscrowFund(
  tx: PrismaTxClient,
  params: {
    contractId: string;
    vendorOrgId: string;
    amountCents: number;
    currency?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }
) {
  const currency = params.currency ?? "USD";
  return postLedgerTransaction(tx, {
    idempotencyKey: params.idempotencyKey ?? `FUND:${params.contractId}`,
    transactionType: "ESCROW_FUND",
    currency,
    contractId: params.contractId,
    description: `Fund escrow for contract ${params.contractId}`,
    metadata: params.metadata,
    entries: [
      {
        accountCode: vendorExternalCode(params.vendorOrgId, currency),
        accountType: "VENDOR_EXTERNAL",
        direction: "DEBIT",
        amountCents: params.amountCents,
        organizationId: params.vendorOrgId,
      },
      {
        accountCode: escrowHoldingCode(params.contractId, currency),
        accountType: "ESCROW_HOLDING",
        direction: "CREDIT",
        amountCents: params.amountCents,
        contractId: params.contractId,
        organizationId: params.vendorOrgId,
      },
    ],
  });
}

export async function postEscrowRelease(
  tx: PrismaTxClient,
  params: {
    contractId: string;
    vendorOrgId: string;
    contractorUserId: string;
    amountCents: number;
    platformFeeBps: number;
    currency?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }
) {
  const currency = params.currency ?? "USD";
  const { contractorNetCents, platformFeeCents } = calculateReleaseSplit(
    params.amountCents,
    params.platformFeeBps
  );

  const entries: ProposedLedgerEntry[] = [
    {
      accountCode: escrowHoldingCode(params.contractId, currency),
      accountType: "ESCROW_HOLDING",
      direction: "DEBIT",
      amountCents: params.amountCents,
      contractId: params.contractId,
      organizationId: params.vendorOrgId,
    },
    {
      accountCode: contractorPayableCode(params.contractorUserId, currency),
      accountType: "CONTRACTOR_PAYABLE",
      direction: "CREDIT",
      amountCents: contractorNetCents,
      ownerUserId: params.contractorUserId,
    },
  ];

  if (platformFeeCents > 0) {
    entries.push({
      accountCode: platformFeeCode(currency),
      accountType: "PLATFORM_FEE",
      direction: "CREDIT",
      amountCents: platformFeeCents,
    });
  }

  const res = await postLedgerTransaction(tx, {
    idempotencyKey: params.idempotencyKey ?? `RELEASE:${params.contractId}`,
    transactionType: "ESCROW_RELEASE",
    currency,
    contractId: params.contractId,
    description: `Release escrow for contract ${params.contractId}`,
    metadata: {
      ...params.metadata,
      contractorNetCents,
      platformFeeCents,
    },
    entries,
  });

  return { ...res, contractorNetCents, platformFeeCents };
}

export async function postContractorPayout(
  tx: PrismaTxClient,
  params: {
    contractId?: string | null;
    contractorUserId: string;
    amountCents: number;
    attemptNumber?: number;
    currency?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }
) {
  const currency = params.currency ?? "USD";
  const attempt = params.attemptNumber ?? 1;
  return postLedgerTransaction(tx, {
    idempotencyKey:
      params.idempotencyKey ??
      `PAYOUT:${params.contractId ?? params.contractorUserId}:${attempt}`,
    transactionType: "CONTRACTOR_PAYOUT",
    currency,
    contractId: params.contractId ?? null,
    description: params.contractId
      ? `Disburse payout to contractor for contract ${params.contractId}`
      : `Disburse contractor wallet withdrawal`,
    metadata: params.metadata,
    entries: [
      {
        accountCode: contractorPayableCode(params.contractorUserId, currency),
        accountType: "CONTRACTOR_PAYABLE",
        direction: "DEBIT",
        amountCents: params.amountCents,
        ownerUserId: params.contractorUserId,
      },
      {
        accountCode: contractorExternalCode(params.contractorUserId, currency),
        accountType: "CONTRACTOR_EXTERNAL",
        direction: "CREDIT",
        amountCents: params.amountCents,
        ownerUserId: params.contractorUserId,
      },
    ],
  });
}

export async function postEscrowRefund(
  tx: PrismaTxClient,
  params: {
    contractId: string;
    vendorOrgId: string;
    amountCents: number;
    currency?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }
) {
  const currency = params.currency ?? "USD";
  return postLedgerTransaction(tx, {
    idempotencyKey: params.idempotencyKey ?? `REFUND:${params.contractId}`,
    transactionType: "ESCROW_REFUND",
    currency,
    contractId: params.contractId,
    description: `Refund escrow to vendor for contract ${params.contractId}`,
    metadata: params.metadata,
    entries: [
      {
        accountCode: escrowHoldingCode(params.contractId, currency),
        accountType: "ESCROW_HOLDING",
        direction: "DEBIT",
        amountCents: params.amountCents,
        contractId: params.contractId,
        organizationId: params.vendorOrgId,
      },
      {
        accountCode: vendorExternalCode(params.vendorOrgId, currency),
        accountType: "VENDOR_EXTERNAL",
        direction: "CREDIT",
        amountCents: params.amountCents,
        organizationId: params.vendorOrgId,
      },
    ],
  });
}

export async function postDisputeSplit(
  tx: PrismaTxClient,
  params: {
    contractId: string;
    disputeId: string;
    vendorOrgId: string;
    contractorUserId: string;
    totalEscrowCents: number;
    contractorAwardGrossCents: number;
    vendorRefundCents: number;
    platformFeeBps: number;
    currency?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }
) {
  const currency = params.currency ?? "USD";
  if (
    params.contractorAwardGrossCents <= 0 ||
    params.vendorRefundCents <= 0 ||
    params.contractorAwardGrossCents + params.vendorRefundCents !==
      params.totalEscrowCents
  ) {
    throw new LedgerInvariantError(
      "Split settlement amounts must be positive and sum exactly to totalEscrowCents",
      {
        totalEscrowCents: params.totalEscrowCents,
        contractorAwardGrossCents: params.contractorAwardGrossCents,
        vendorRefundCents: params.vendorRefundCents,
      }
    );
  }

  const { contractorNetCents, platformFeeCents } = calculateReleaseSplit(
    params.contractorAwardGrossCents,
    params.platformFeeBps
  );

  const entries: ProposedLedgerEntry[] = [
    {
      accountCode: escrowHoldingCode(params.contractId, currency),
      accountType: "ESCROW_HOLDING",
      direction: "DEBIT",
      amountCents: params.totalEscrowCents,
      contractId: params.contractId,
      organizationId: params.vendorOrgId,
    },
    {
      accountCode: contractorPayableCode(params.contractorUserId, currency),
      accountType: "CONTRACTOR_PAYABLE",
      direction: "CREDIT",
      amountCents: contractorNetCents,
      ownerUserId: params.contractorUserId,
    },
    {
      accountCode: vendorExternalCode(params.vendorOrgId, currency),
      accountType: "VENDOR_EXTERNAL",
      direction: "CREDIT",
      amountCents: params.vendorRefundCents,
      organizationId: params.vendorOrgId,
    },
  ];

  if (platformFeeCents > 0) {
    entries.push({
      accountCode: platformFeeCode(currency),
      accountType: "PLATFORM_FEE",
      direction: "CREDIT",
      amountCents: platformFeeCents,
    });
  }

  const res = await postLedgerTransaction(tx, {
    idempotencyKey:
      params.idempotencyKey ??
      `DISPUTE_SPLIT:${params.contractId}:${params.disputeId}`,
    transactionType: "DISPUTE_SPLIT",
    currency,
    contractId: params.contractId,
    description: `Split dispute settlement for contract ${params.contractId}`,
    metadata: {
      ...params.metadata,
      disputeId: params.disputeId,
      contractorAwardGrossCents: params.contractorAwardGrossCents,
      contractorNetCents,
      platformFeeCents,
      vendorRefundCents: params.vendorRefundCents,
    },
    entries,
  });

  return { ...res, contractorNetCents, platformFeeCents };
}

/**
 * Reconciles every LedgerAccount's materialized balance against raw LedgerEntry rows
 * and verifies the global FBO accounting identity:
 * (VENDOR_EXTERNAL_DR - CONTRACTOR_EXTERNAL_CR) === (ESCROW_HOLDING_CR + CONTRACTOR_PAYABLE_CR + PLATFORM_FEE_CR)
 */
export async function verifyGlobalAccountingIdentity(
  db: AppPrismaClient,
  currency = "USD"
) {
  const accounts = await db.ledgerAccount.findMany({
    where: { currency },
    include: { entries: true },
  });

  const mismatches: Array<{ code: string; cached: number; recomputed: number }> =
    [];
  const totalsByType: Record<LedgerAccountType, number> = {
    VENDOR_EXTERNAL: 0,
    ESCROW_HOLDING: 0,
    CONTRACTOR_PAYABLE: 0,
    PLATFORM_FEE: 0,
    CONTRACTOR_EXTERNAL: 0,
  };

  for (const acct of accounts) {
    let recomputed = 0;
    for (const entry of acct.entries) {
      recomputed +=
        entry.direction === acct.normalBalance
          ? entry.amountCents
          : -entry.amountCents;
    }
    if (recomputed !== acct.balanceCents) {
      mismatches.push({
        code: acct.code,
        cached: acct.balanceCents,
        recomputed,
      });
    }
    totalsByType[acct.accountType as LedgerAccountType] += recomputed;
  }

  const netFboCash =
    totalsByType.VENDOR_EXTERNAL - totalsByType.CONTRACTOR_EXTERNAL;
  const totalObligationsAndRevenue =
    totalsByType.ESCROW_HOLDING +
    totalsByType.CONTRACTOR_PAYABLE +
    totalsByType.PLATFORM_FEE;

  return {
    valid: mismatches.length === 0 && netFboCash === totalObligationsAndRevenue,
    netFboCash,
    totalObligationsAndRevenue,
    totalsByType,
    mismatches,
  };
}
