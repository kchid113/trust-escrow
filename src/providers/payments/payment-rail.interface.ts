export type PaymentRailKey = "SIMULATED" | "STRIPE_CONNECT" | "ACH_FBO";

export type RailOperationStatus =
  | "INITIATED"
  | "PROCESSING"
  | "SETTLED"
  | "FAILED"
  | "REVERSED";

export interface EnsureContractorAccountInput {
  connectionId: string;
  contractorUserId: string;
  email: string;
  returnUrl: string;
  refreshUrl: string;
}

export interface EnsureContractorAccountResult {
  externalPayoutAccountRef: string;
  onboardingStatus: "NOT_STARTED" | "PENDING_KYC" | "VERIFIED" | "RESTRICTED";
  onboardingUrl?: string;
}

export interface CreateFundingIntentInput {
  contractId: string;
  vendorOrgId: string;
  externalCustomerRef?: string | null;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  metadata?: Record<string, string>;
}

export interface CreateFundingIntentResult {
  provider: PaymentRailKey;
  externalRefId: string;
  status: RailOperationStatus;
  clientSecret?: string;
  settledAt?: Date;
}

export interface DisbursePayoutInput {
  contractId: string;
  contractorUserId: string;
  externalPayoutAccountRef: string;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  sourceFundingRefId?: string;
}

export interface DisbursePayoutResult {
  provider: PaymentRailKey;
  externalRefId: string;
  status: RailOperationStatus;
  settledAt?: Date;
}

export interface RefundToVendorInput {
  contractId: string;
  originalFundingRefId: string;
  amountCents: number;
  currency: string;
  reason:
    | "MUTUAL_CANCEL"
    | "DISPUTE_FULL_REFUND"
    | "DISPUTE_SPLIT"
    | "LATE_CANCEL_SPLIT"
    | "DRIVER_NO_SHOW";
  idempotencyKey: string;
}

export interface RefundToVendorResult {
  provider: PaymentRailKey;
  externalRefId: string;
  status: RailOperationStatus;
  settledAt?: Date;
}

export type NormalizedWebhookEventType =
  | "FUNDING_SETTLED"
  | "FUNDING_FAILED"
  | "PAYOUT_SETTLED"
  | "PAYOUT_FAILED"
  | "PAYOUT_REVERSED"
  | "REFUND_SETTLED"
  | "REFUND_FAILED"
  | "CONTRACTOR_ACCOUNT_UPDATED"
  | "IGNORED";

export interface NormalizedWebhookEvent {
  provider: PaymentRailKey;
  providerEventId: string;
  eventType: NormalizedWebhookEventType;
  externalRefId: string;
  contractId?: string;
  amountCents?: number;
  currency?: string;
  failureCode?: string;
  failureMessage?: string;
  occurredAt: Date;
  rawPayloadJson: string;
}

export interface PaymentRailProvider {
  readonly providerKey: PaymentRailKey;
  ensureContractorPayoutAccount(
    input: EnsureContractorAccountInput
  ): Promise<EnsureContractorAccountResult>;
  createFundingIntent(
    input: CreateFundingIntentInput
  ): Promise<CreateFundingIntentResult>;
  disbursePayout(input: DisbursePayoutInput): Promise<DisbursePayoutResult>;
  refundToVendor(input: RefundToVendorInput): Promise<RefundToVendorResult>;
  verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>
  ): Promise<NormalizedWebhookEvent>;
}
