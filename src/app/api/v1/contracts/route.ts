import { NextResponse } from "next/server";
import { createContractFromTemplate } from "@/domain/services/contract.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { CreateContractSchema } from "@/schemas/api.schema";
import { isArbiterSession } from "@/security/rbac";

export async function GET() {
  return withApiHandler(async () => {
    const session = await requireSession();
    const where = isArbiterSession(session)
      ? {}
      : session.vendorOrgId
        ? { vendorOrgId: session.vendorOrgId }
        : { contractorUserId: session.userId };

    const contracts = await prisma.contract.findMany({
      where,
      include: {
        vendorOrg: { select: { id: true, name: true } },
        contractorUser: {
          select: { id: true, fullName: true, email: true, vehicleInfo: true },
        },
        disputes: { orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ contracts });
  });
}

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const body = CreateContractSchema.parse(await request.json());
    const contract = await createContractFromTemplate(session, body, {
      ipAddressHash: extractRequestIpHash(request),
    });
    return NextResponse.json({ contract }, { status: 201 });
  });
}
