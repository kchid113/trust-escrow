import { NextResponse } from "next/server";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { AcceptInviteSchema } from "@/schemas/api.schema";
import { sha256Hex } from "@/security/crypto";

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const body = AcceptInviteSchema.parse(await request.json());

    const org = await prisma.organization.findUnique({
      where: { inviteCode: body.inviteCode.trim().toUpperCase() },
      include: { members: { take: 1 } },
    });

    if (!org) {
      throw new NotFoundError(
        `No vendor found for invite code "${body.inviteCode}"`
      );
    }

    if (body.vehicleInfo) {
      await prisma.user.update({
        where: { id: session.userId },
        data: { vehicleInfo: body.vehicleInfo },
      });
    }

    const connection = await prisma.vendorContractorConnection.upsert({
      where: {
        vendorOrgId_inviteEmail: {
          vendorOrgId: org.id,
          inviteEmail: session.email.toLowerCase(),
        },
      },
      update: {
        contractorUserId: session.userId,
        status: "ACTIVE",
        payoutOnboardingStatus: "VERIFIED",
        externalPayoutAccountRef: `sim_acct_${session.userId}`,
        acceptedAt: new Date(),
      },
      create: {
        vendorOrgId: org.id,
        contractorUserId: session.userId,
        invitedByUserId: org.members[0]?.userId ?? session.userId,
        inviteEmail: session.email.toLowerCase(),
        inviteTokenHash: sha256Hex(`${org.id}:${session.userId}:${Date.now()}`),
        status: "ACTIVE",
        payoutOnboardingStatus: "VERIFIED",
        externalPayoutAccountRef: `sim_acct_${session.userId}`,
        acceptedAt: new Date(),
      },
      include: {
        vendorOrg: { select: { id: true, name: true, inviteCode: true } },
      },
    });

    return NextResponse.json({ connection });
  });
}
