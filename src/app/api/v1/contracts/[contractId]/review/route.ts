import { NextResponse } from "next/server";
import {
  acceptAndReleaseEscrow,
  adjudicateEvidenceItem,
  requestEvidenceRevision,
} from "@/domain/services/review.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { ReviewContractSchema } from "@/schemas/api.schema";
import { executeIdempotent } from "@/security/idempotency";

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const body = ReviewContractSchema.parse(await request.json());
    const ipAddressHash = extractRequestIpHash(request);

    if (body.action === "ITEM_APPROVE" || body.action === "ITEM_FLAG") {
      const submission = await adjudicateEvidenceItem(session, contractId, body, {
        ipAddressHash,
      });
      return NextResponse.json({ submission });
    }

    if (body.action === "REQUEST_REVISION") {
      const rev = await requestEvidenceRevision(session, contractId, body, {
        ipAddressHash,
      });
      return NextResponse.json(rev);
    }

    const idempotencyKey =
      request.headers.get("idempotency-key") ??
      `release:${contractId}:v${body.expectedVersion}`;

    const result = await executeIdempotent(
      {
        scopeKey: `POST:/contracts/${contractId}/review:FINAL_ACCEPT:${session.userId}`,
        idempotencyKey,
        payload: body,
      },
      async () => {
        const released = await acceptAndReleaseEscrow(session, contractId, body, {
          ipAddressHash,
        });
        return { status: 200, body: released };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  });
}
