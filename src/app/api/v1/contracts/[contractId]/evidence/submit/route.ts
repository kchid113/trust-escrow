import { NextResponse } from "next/server";
import { submitEvidenceBundle } from "@/domain/services/evidence.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { SubmitEvidenceBundleSchema } from "@/schemas/api.schema";
import { executeIdempotent } from "@/security/idempotency";

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const body = SubmitEvidenceBundleSchema.parse(await request.json());
    const idempotencyKey =
      request.headers.get("idempotency-key") ??
      `submit-evidence:${contractId}:v${body.expectedVersion}`;

    const result = await executeIdempotent(
      {
        scopeKey: `POST:/contracts/${contractId}/evidence/submit:${session.userId}`,
        idempotencyKey,
        payload: body,
      },
      async () => {
        const submitted = await submitEvidenceBundle(session, contractId, body, {
          ipAddressHash: extractRequestIpHash(request),
        });
        return { status: 200, body: submitted };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  });
}
