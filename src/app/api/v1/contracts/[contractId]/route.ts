import { NextResponse } from "next/server";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { authorizeContractAction } from "@/security/rbac";

export async function GET(
  _request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;

    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        vendorOrg: { select: { id: true, name: true, demoBankBalanceCents: true } },
        contractorUser: {
          select: { id: true, fullName: true, email: true, vehicleInfo: true },
        },
        snapshot: true,
        evidentiaryItems: {
          orderBy: { sortOrder: "asc" },
          include: {
            evidenceSubmissions: { orderBy: { submissionRound: "desc" } },
          },
        },
        revisionRequests: { orderBy: { submissionRound: "desc" } },
        acceptances: { orderBy: { acceptedAt: "asc" } },
        disputes: {
          orderBy: { createdAt: "desc" },
          include: {
            openedByUser: { select: { id: true, fullName: true, email: true } },
            assignedArbiter: { select: { id: true, fullName: true, email: true } },
          },
        },
        ledgerTransactions: {
          orderBy: { postedAt: "asc" },
          include: {
            entries: { include: { account: { select: { code: true, accountType: true } } } },
          },
        },
        auditEvents: {
          orderBy: { seq: "asc" },
          include: { actorUser: { select: { id: true, fullName: true, email: true } } },
        },
      },
    });

    if (!contract) {
      throw new NotFoundError("Contract not found");
    }

    authorizeContractAction(session, "READ", contract);

    // Strip internal PIN hashes from API response
    const { boardingPinHash: _h, boardingPinSalt: _s, ...safeContract } = contract;
    void _h;
    void _s;

    return NextResponse.json({ contract: safeContract });
  });
}
