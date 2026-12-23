import { NextResponse } from "next/server";
import { processExpiredReviewTimeouts } from "@/domain/services/review.service";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { assertCronSecret, isDemoSwitcherEnabled } from "@/security/auth";

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const raw = await request.text();
    const body = raw
      ? (JSON.parse(raw) as { forceContractId?: string })
      : {};

    if (body.forceContractId && isDemoSwitcherEnabled()) {
      // Dev/demo mode: allow signed-in reviewer to click "Simulate SLA Expiry (+48h)"
      await requireSession();
      const res = await processExpiredReviewTimeouts({
        forceContractId: body.forceContractId,
      });
      return NextResponse.json(res);
    }

    assertCronSecret(request.headers.get("x-cron-secret"));
    const res = await processExpiredReviewTimeouts();
    return NextResponse.json(res);
  });
}
