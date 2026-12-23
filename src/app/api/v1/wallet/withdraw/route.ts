import { NextResponse } from "next/server";
import { withdrawDriverPayableToBank } from "@/domain/services/wallet.service";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { WalletWithdrawSchema } from "@/schemas/api.schema";

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const raw = await request.text();
    const body = raw ? WalletWithdrawSchema.parse(JSON.parse(raw)) : {};
    const result = await withdrawDriverPayableToBank(session, body.amountCents);
    return NextResponse.json(result);
  });
}
