export const LEDGER_ACCOUNT_TYPES = [
  "VENDOR_EXTERNAL",
  "ESCROW_HOLDING",
  "CONTRACTOR_PAYABLE",
  "PLATFORM_FEE",
  "CONTRACTOR_EXTERNAL",
] as const;

export type LedgerAccountType = (typeof LEDGER_ACCOUNT_TYPES)[number];

export type EntryDirection = "DEBIT" | "CREDIT";

export const ACCOUNT_NORMAL_BALANCE: Record<LedgerAccountType, EntryDirection> = {
  VENDOR_EXTERNAL: "DEBIT",
  ESCROW_HOLDING: "CREDIT",
  CONTRACTOR_PAYABLE: "CREDIT",
  PLATFORM_FEE: "CREDIT",
  CONTRACTOR_EXTERNAL: "CREDIT",
};

/**
 * Accounts that must NEVER drop below 0 cents.
 */
export const NON_NEGATIVE_ACCOUNT_TYPES: ReadonlySet<LedgerAccountType> = new Set([
  "ESCROW_HOLDING",
  "CONTRACTOR_PAYABLE",
]);

export function vendorExternalCode(vendorOrgId: string, currency = "USD"): string {
  return `VENDOR_EXTERNAL:${vendorOrgId}:${currency}`;
}

export function escrowHoldingCode(contractId: string, currency = "USD"): string {
  return `ESCROW_HOLDING:${contractId}:${currency}`;
}

export function contractorPayableCode(
  contractorUserId: string,
  currency = "USD"
): string {
  return `CONTRACTOR_PAYABLE:${contractorUserId}:${currency}`;
}

export function platformFeeCode(currency = "USD"): string {
  return `PLATFORM_FEE:SYSTEM:${currency}`;
}

export function contractorExternalCode(
  contractorUserId: string,
  currency = "USD"
): string {
  return `CONTRACTOR_EXTERNAL:${contractorUserId}:${currency}`;
}
