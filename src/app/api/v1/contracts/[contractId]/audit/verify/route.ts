import { NextResponse } from "next/server";
import { verifyContractAuditChain } from "@/domain/services/audit.service";
import { getStorageProvider } from "@/lib/container";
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
      select: { id: true, vendorOrgId: true, contractorUserId: true },
    });
    if (!contract) {
      throw new NotFoundError("Contract not found");
    }
    authorizeContractAction(session, "READ", contract);

    const verification = await verifyContractAuditChain(
      prisma,
      contractId,
      getStorageProvider()
    );
    return NextResponse.json(verification);
  });
}
