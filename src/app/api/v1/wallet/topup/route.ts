import { NextResponse } from "next/server";
import { topUpVendorDemoBank } from "@/domain/services/wallet.service";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { WalletTopUpSchema } from "@/schemas/api.schema";

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const body = WalletTopUpSchema.parse(await request.json());
    const result = await topUpVendorDemoBank(session, body.amountCents);
    return NextResponse.json(result);
  });
}
