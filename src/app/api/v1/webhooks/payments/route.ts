import { NextResponse } from "next/server";
import { getPaymentRailProvider } from "@/lib/container";
import { withApiHandler } from "@/lib/api-handler";
import { isPrismaUniqueConstraintError, prisma } from "@/lib/prisma";

/**
 * Production Payment Rail Webhook Receiver Skeleton.
 *
 * Uses PaymentRailProvider.verifyAndNormalizeWebhook() + PaymentWebhookEvent inbox deduplication
 * so async Stripe Connect / ACH webhooks reconcile funding, payout, and refund state exactly once.
 */
export async function POST(request: Request) {
  return withApiHandler(async () => {
    const rawBody = await request.text();
    const headers: Record<string, string | undefined> = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const rail = getPaymentRailProvider();
    const normalized = await rail.verifyAndNormalizeWebhook(rawBody, headers);

    try {
      await prisma.paymentWebhookEvent.create({
        data: {
          provider: normalized.provider,
          providerEventId: normalized.providerEventId,
          eventType: normalized.eventType,
          payloadJson: normalized.rawPayloadJson,
          processingStatus: "PROCESSED",
          processedAt: new Date(),
        },
      });
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        // Safe duplicate redelivery -> acknowledge with 200 OK
        return NextResponse.json({ received: true, deduplicated: true });
      }
      throw err;
    }

    return NextResponse.json({
      received: true,
      provider: normalized.provider,
      eventType: normalized.eventType,
    });
  });
}
