import { InsufficientEscrowError, LedgerInvariantError } from "@/lib/errors";
import {
  NON_NEGATIVE_ACCOUNT_TYPES,
  type EntryDirection,
  type LedgerAccountType,
} from "./accounts";

export interface ProposedLedgerEntry {
  accountCode: string;
  accountType: LedgerAccountType;
  direction: EntryDirection;
  amountCents: number;
  organizationId?: string | null;
  ownerUserId?: string | null;
  contractId?: string | null;
}

/**
 * Deterministic half-up integer basis-point fee calculation with zero penny leakage.
 * Invariant: contractorNetCents + platformFeeCents === grossCents.
 */
export function calculateReleaseSplit(
  grossCents: number,
  platformFeeBps: number
): { contractorNetCents: number; platformFeeCents: number } {
  if (!Number.isInteger(grossCents) || grossCents <= 0) {
    throw new LedgerInvariantError("grossCents must be a positive integer", {
      grossCents,
    });
  }
  if (
    !Number.isInteger(platformFeeBps) ||
    platformFeeBps < 0 ||
    platformFeeBps > 2500
  ) {
    throw new LedgerInvariantError(
      "platformFeeBps must be an integer between 0 and 2500 (0% - 25%)",
      { platformFeeBps }
    );
  }

  const platformFeeCents = Math.floor(
    (grossCents * platformFeeBps + 5_000) / 10_000
  );
  const contractorNetCents = grossCents - platformFeeCents;

  if (contractorNetCents + platformFeeCents !== grossCents) {
    throw new LedgerInvariantError("Fee split failed penny conservation check");
  }

  return { contractorNetCents, platformFeeCents };
}

/**
 * Enforces fundamental double-entry accounting invariants prior to DB write:
 * - At least 2 entries
 * - Every amount is a strictly positive integer in minor units
 * - SUM(DEBIT) === SUM(CREDIT)
 */
export function assertBalancedEntries(
  entries: readonly ProposedLedgerEntry[]
): { totalCents: number } {
  if (entries.length < 2) {
    throw new LedgerInvariantError(
      "A ledger transaction must contain at least 2 entries",
      { entryCount: entries.length }
    );
  }

  let debitTotal = 0;
  let creditTotal = 0;

  for (const entry of entries) {
    if (!Number.isInteger(entry.amountCents) || entry.amountCents <= 0) {
      throw new LedgerInvariantError(
        "Every ledger entry amountCents must be a strictly positive integer",
        { accountCode: entry.accountCode, amountCents: entry.amountCents }
      );
    }
    if (entry.direction === "DEBIT") {
      debitTotal += entry.amountCents;
    } else if (entry.direction === "CREDIT") {
      creditTotal += entry.amountCents;
    } else {
      throw new LedgerInvariantError(
        `Invalid ledger entry direction: ${String(entry.direction)}`
      );
    }
  }

  if (debitTotal !== creditTotal) {
    throw new LedgerInvariantError(
      `Unbalanced ledger transaction: debits (${debitTotal}) !== credits (${creditTotal})`,
      { debitTotal, creditTotal }
    );
  }

  return { totalCents: debitTotal };
}

/**
 * Computes next account balance according to GAAP normal balance direction
 * and enforces the non-negative guard on custodial escrow and payable accounts.
 */
export function computeNewAccountBalance(params: {
  accountCode: string;
  accountType: LedgerAccountType;
  normalBalance: EntryDirection;
  currentBalanceCents: number;
  direction: EntryDirection;
  amountCents: number;
}): number {
  const {
    accountCode,
    accountType,
    normalBalance,
    currentBalanceCents,
    direction,
    amountCents,
  } = params;

  const delta = direction === normalBalance ? amountCents : -amountCents;
  const nextBalance = currentBalanceCents + delta;

  if (NON_NEGATIVE_ACCOUNT_TYPES.has(accountType) && nextBalance < 0) {
    throw new InsufficientEscrowError(
      accountCode,
      currentBalanceCents,
      amountCents
    );
  }

  return nextBalance;
}
