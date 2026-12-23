import { NextResponse } from "next/server";
import { openContractDispute } from "@/domain/services/dispute.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { OpenDisputeSchema } from "@/schemas/api.schema";

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const body = OpenDisputeSchema.parse(await request.json());
    const result = await openContractDispute(session, contractId, body, {
      ipAddressHash: extractRequestIpHash(request),
    });
    return NextResponse.json(result, { status: 201 });
  });
}
