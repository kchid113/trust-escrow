import { NextResponse } from "next/server";
import { getOptionalSession, withApiHandler } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export async function GET() {
  return withApiHandler(async () => {
    const session = await getOptionalSession();
    if (!session) {
      return NextResponse.json({
        user: null,
        demoMode: isDemoSwitcherEnabled(),
      });
    }

    const org = session.vendorOrgId
      ? await prisma.organization.findUnique({
          where: { id: session.vendorOrgId },
          select: { name: true, inviteCode: true, demoBankBalanceCents: true },
        })
      : null;

    return NextResponse.json({
      user: {
        ...session,
        orgName: org?.name ?? null,
        inviteCode: org?.inviteCode ?? null,
      },
      demoMode: isDemoSwitcherEnabled(),
    });
  });
}
