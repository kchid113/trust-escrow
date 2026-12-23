import { NextResponse } from "next/server";
import { fundContractEscrow } from "@/domain/services/contract.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { FundContractSchema } from "@/schemas/api.schema";
import { executeIdempotent } from "@/security/idempotency";

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const body = FundContractSchema.parse(await request.json());
    const idempotencyKey =
      request.headers.get("idempotency-key") ??
      `fund:${contractId}:v${body.expectedVersion}`;

    const result = await executeIdempotent(
      {
        scopeKey: `POST:/contracts/${contractId}/fund:${session.userId}`,
        idempotencyKey,
        payload: body,
      },
      async () => {
        const funded = await fundContractEscrow(session, contractId, body, {
          ipAddressHash: extractRequestIpHash(request),
        });
        return { status: 200, body: funded };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  });
}
