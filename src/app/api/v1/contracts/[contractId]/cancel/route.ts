import { NextResponse } from "next/server";
import { z } from "zod";
import { cancelContract } from "@/domain/services/contract.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";

const CancelSchema = z.object({
  expectedVersion: z.number().int().positive(),
  mode: z.enum(["PRE_FUNDING", "MUTUAL_REFUND", "LATE_CANCEL_SPLIT"]).optional(),
  lateCancelFeePercent: z.number().int().min(1).max(99).optional(),
  reason: z.string().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const body = CancelSchema.parse(await request.json());
    const contract = await cancelContract(session, contractId, body, {
      ipAddressHash: extractRequestIpHash(request),
    });
    return NextResponse.json({ contract });
  });
}
