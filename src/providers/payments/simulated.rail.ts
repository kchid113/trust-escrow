import crypto from "crypto";
import { ValidationError } from "@/lib/errors";
import { sha256Hex } from "@/security/crypto";
import type {
  CreateFundingIntentInput,
  CreateFundingIntentResult,
  DisbursePayoutInput,
  DisbursePayoutResult,
  EnsureContractorAccountInput,
  EnsureContractorAccountResult,
  NormalizedWebhookEvent,
  PaymentRailProvider,
  RefundToVendorInput,
  RefundToVendorResult,
} from "./payment-rail.interface";

/**
 * Deterministic MVP payment rail provider that settles funding, payouts,
 * and refunds synchronously against the internal double-entry ledger.
 */
export class SimulatedEscrowRailProvider implements PaymentRailProvider {
  public readonly providerKey = "SIMULATED" as const;

  async ensureContractorPayoutAccount(
    input: EnsureContractorAccountInput
  ): Promise<EnsureContractorAccountResult> {
    return {
      externalPayoutAccountRef: `sim_acct_${input.contractorUserId}`,
      onboardingStatus: "VERIFIED",
    };
  }

  async createFundingIntent(
    input: CreateFundingIntentInput
  ): Promise<CreateFundingIntentResult> {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      throw new ValidationError("Funding amount must be a positive integer in cents");
    }
    const shortHash = sha256Hex(input.idempotencyKey).slice(0, 16);
    return {
      provider: this.providerKey,
      externalRefId: `sim_pi_${shortHash}`,
      status: "SETTLED",
      settledAt: new Date(),
    };
  }

  async disbursePayout(
    input: DisbursePayoutInput
  ): Promise<DisbursePayoutResult> {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      throw new ValidationError("Payout amount must be a positive integer in cents");
    }
    const shortHash = sha256Hex(input.idempotencyKey).slice(0, 16);
    return {
      provider: this.providerKey,
      externalRefId: `sim_po_${shortHash}`,
      status: "SETTLED",
      settledAt: new Date(),
    };
  }

  async refundToVendor(
    input: RefundToVendorInput
  ): Promise<RefundToVendorResult> {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      throw new ValidationError("Refund amount must be a positive integer in cents");
    }
    const shortHash = sha256Hex(input.idempotencyKey).slice(0, 16);
    return {
      provider: this.providerKey,
      externalRefId: `sim_re_${shortHash}`,
      status: "SETTLED",
      settledAt: new Date(),
    };
  }

  async verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>
  ): Promise<NormalizedWebhookEvent> {
    const webhookSecret = process.env.SIMULATED_WEBHOOK_SECRET;
    if (webhookSecret) {
      const sig = headers["x-simulated-signature"];
      const expected = crypto
        .createHmac("sha256", webhookSecret)
        .update(rawBody)
        .digest("hex");
      if (
        !sig ||
        sig.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
      ) {
        throw new ValidationError("Invalid simulated webhook signature");
      }
    }

    const parsed = JSON.parse(rawBody) as Partial<NormalizedWebhookEvent>;
    if (!parsed.providerEventId || !parsed.eventType || !parsed.externalRefId) {
      throw new ValidationError("Malformed simulated webhook payload");
    }

    return {
      provider: this.providerKey,
      providerEventId: parsed.providerEventId,
      eventType: parsed.eventType,
      externalRefId: parsed.externalRefId,
      contractId: parsed.contractId,
      amountCents: parsed.amountCents,
      currency: parsed.currency ?? "USD",
      failureCode: parsed.failureCode,
      failureMessage: parsed.failureMessage,
      occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : new Date(),
      rawPayloadJson: rawBody,
    };
  }
}
