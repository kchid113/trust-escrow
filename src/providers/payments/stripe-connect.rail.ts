import { AppError } from "@/lib/errors";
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
 * Production PaymentRailProvider Skeleton for Stripe Connect Express + Escrow FBO.
 *
 * How to activate real payments later (zero domain/FSM/ledger rewrite required):
 * 1. Install `stripe` (`npm install stripe`) and set:
 *    - PAYMENT_RAIL="stripe_connect"
 *    - STRIPE_SECRET_KEY="sk_test_..."
 *    - STRIPE_WEBHOOK_SECRET="whsec_..."
 * 2. Implement the 5 methods below using the Stripe SDK:
 *    - ensureContractorPayoutAccount: stripe.accounts.create({ type: "express" }) + accountLinks.create(...)
 *    - createFundingIntent: stripe.paymentIntents.create({ amount, currency, transfer_group: contractId }, { idempotencyKey })
 *      -> returns status: "INITIATED" + clientSecret so the UI collects payment via Stripe Elements;
 *         actual ESCROW_FUND ledger posting happens asynchronously when `/api/v1/webhooks/payments` receives `payment_intent.succeeded`.
 *    - disbursePayout: stripe.transfers.create({ amount, currency, destination: externalPayoutAccountRef, transfer_group: contractId }, { idempotencyKey })
 *    - refundToVendor: stripe.refunds.create({ payment_intent: originalFundingRefId, amount: amountCents }, { idempotencyKey })
 *    - verifyAndNormalizeWebhook: stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET)
 */
export class StripeConnectRailProvider implements PaymentRailProvider {
  public readonly providerKey = "STRIPE_CONNECT" as const;

  private notConfigured(method: string): never {
    throw new AppError(
      "PAYMENT_RAIL_NOT_CONFIGURED",
      `StripeConnectRailProvider.${method}() is a production skeleton. Configure STRIPE_SECRET_KEY and wire the Stripe SDK, or set PAYMENT_RAIL="simulated" for local demo mode.`,
      501,
      { provider: this.providerKey, method }
    );
  }

  async ensureContractorPayoutAccount(
    _input: EnsureContractorAccountInput
  ): Promise<EnsureContractorAccountResult> {
    this.notConfigured("ensureContractorPayoutAccount");
  }

  async createFundingIntent(
    _input: CreateFundingIntentInput
  ): Promise<CreateFundingIntentResult> {
    this.notConfigured("createFundingIntent");
  }

  async disbursePayout(
    _input: DisbursePayoutInput
  ): Promise<DisbursePayoutResult> {
    this.notConfigured("disbursePayout");
  }

  async refundToVendor(
    _input: RefundToVendorInput
  ): Promise<RefundToVendorResult> {
    this.notConfigured("refundToVendor");
  }

  async verifyAndNormalizeWebhook(
    _rawBody: string,
    _headers: Record<string, string | undefined>
  ): Promise<NormalizedWebhookEvent> {
    this.notConfigured("verifyAndNormalizeWebhook");
  }
}
