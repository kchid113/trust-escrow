import { NextResponse } from "next/server";
import { resolveDisputeAsArbiter } from "@/domain/services/dispute.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { ResolveDisputeSchema } from "@/schemas/api.schema";
import { executeIdempotent } from "@/security/idempotency";

export async function POST(
  request: Request,
  context: { params: Promise<{ disputeId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { disputeId } = await context.params;
    const body = ResolveDisputeSchema.parse(await request.json());
    const idempotencyKey =
      request.headers.get("idempotency-key") ??
      `resolve:${disputeId}:v${body.expectedVersion}`;

    const result = await executeIdempotent(
      {
        scopeKey: `POST:/disputes/${disputeId}/resolve:${session.userId}`,
        idempotencyKey,
        payload: body,
      },
      async () => {
        const resolved = await resolveDisputeAsArbiter(session, disputeId, body, {
          ipAddressHash: extractRequestIpHash(request),
        });
        return { status: 200, body: resolved };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  });
}
