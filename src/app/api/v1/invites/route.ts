import { NextResponse } from "next/server";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { ForbiddenError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { CreateInviteSchema } from "@/schemas/api.schema";
import { generateInviteToken } from "@/security/crypto";

export async function GET() {
  return withApiHandler(async () => {
    const session = await requireSession();
    const connections = session.vendorOrgId
      ? await prisma.vendorContractorConnection.findMany({
          where: { vendorOrgId: session.vendorOrgId },
          include: {
            contractorUser: {
              select: { id: true, fullName: true, email: true, vehicleInfo: true },
            },
            _count: { select: { contracts: true } },
          },
          orderBy: { createdAt: "desc" },
        })
      : await prisma.vendorContractorConnection.findMany({
          where: {
            OR: [
              { contractorUserId: session.userId },
              { inviteEmail: session.email.toLowerCase() },
            ],
          },
          include: {
            vendorOrg: { select: { id: true, name: true, inviteCode: true } },
            _count: { select: { contracts: true } },
          },
          orderBy: { createdAt: "desc" },
        });

    return NextResponse.json({ connections });
  });
}

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const session = await requireSession();
    if (!session.vendorOrgId) {
      throw new ForbiddenError("Only vendors can invite contractors");
    }
    const body = CreateInviteSchema.parse(await request.json());
    const { rawToken, tokenHash } = generateInviteToken();

    const connection = await prisma.vendorContractorConnection.upsert({
      where: {
        vendorOrgId_inviteEmail: {
          vendorOrgId: session.vendorOrgId,
          inviteEmail: body.driverEmail.toLowerCase(),
        },
      },
      update: {
        inviteTokenHash: tokenHash,
        inviteExpiresAt: new Date(Date.now() + 72 * 3600_000),
      },
      create: {
        vendorOrgId: session.vendorOrgId,
        invitedByUserId: session.userId,
        inviteEmail: body.driverEmail.toLowerCase(),
        inviteTokenHash: tokenHash,
        inviteExpiresAt: new Date(Date.now() + 72 * 3600_000),
        status: "INVITED",
        payoutOnboardingStatus: "VERIFIED",
      },
    });

    return NextResponse.json(
      {
        connection,
        inviteToken: rawToken,
      },
      { status: 201 }
    );
  });
}
