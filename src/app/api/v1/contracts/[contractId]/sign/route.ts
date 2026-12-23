import { NextResponse } from "next/server";
import { signContractAsContractor } from "@/domain/services/contract.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { SignContractSchema } from "@/schemas/api.schema";
import { executeIdempotent } from "@/security/idempotency";

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const body = SignContractSchema.parse(await request.json());
    const idempotencyKey =
      request.headers.get("idempotency-key") ??
      `sign:${contractId}:v${body.expectedVersion}`;

    const result = await executeIdempotent(
      {
        scopeKey: `POST:/contracts/${contractId}/sign:${session.userId}`,
        idempotencyKey,
        payload: body,
      },
      async () => {
        const contract = await signContractAsContractor(session, contractId, body, {
          ipAddressHash: extractRequestIpHash(request),
        });
        return { status: 200, body: { contract } };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  });
}
