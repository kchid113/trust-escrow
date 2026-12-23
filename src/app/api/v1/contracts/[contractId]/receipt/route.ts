import { NextResponse } from "next/server";
import { verifyContractAuditChain } from "@/domain/services/audit.service";
import { getStorageProvider } from "@/lib/container";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { authorizeContractAction } from "@/security/rbac";

/**
 * Generates a downloadable cryptographic Settlement Receipt JSON summarizing
 * the frozen contract snapshot, dual-party acceptances, balanced double-entry
 * ledger entries, dispute rulings (if any), and hash-chain verification result.
 */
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
        vendorOrg: { select: { id: true, name: true } },
        contractorUser: { select: { id: true, fullName: true, email: true } },
        snapshot: true,
        acceptances: { orderBy: { acceptedAt: "asc" } },
        disputes: { orderBy: { createdAt: "desc" } },
        ledgerTransactions: {
          orderBy: { postedAt: "asc" },
          include: {
            entries: { include: { account: { select: { code: true, accountType: true } } } },
          },
        },
      },
    });
    if (!contract) {
      throw new NotFoundError("Contract not found");
    }

    authorizeContractAction(session, "READ", contract);

    const auditVerification = await verifyContractAuditChain(
      prisma,
      contract.id,
      getStorageProvider()
    );

    const receipt = {
      receiptVersion: "1.0",
      generatedAt: new Date().toISOString(),
      contract: {
        id: contract.id,
        contractNumber: contract.contractNumber,
        title: contract.title,
        status: contract.status,
        escrowStatus: contract.escrowStatus,
        releaseReason: contract.releaseReason,
        currency: contract.currency,
        amountCents: contract.amountCents,
        platformFeeBps: contract.platformFeeBps,
        vendor: contract.vendorOrg,
        contractor: contract.contractorUser,
        contractorSignedAt: contract.contractorSignedAt,
        fundedAt: contract.fundedAt,
        completedAt: contract.completedAt,
      },
      immutableSnapshot: contract.snapshot
        ? {
            sha256Hash: contract.snapshot.sha256Hash,
            templateVersionNumber: contract.snapshot.templateVersionNumber,
            frozenAt: contract.snapshot.frozenAt,
          }
        : null,
      dualPartyAcceptances: contract.acceptances.map((a) => ({
        partyRole: a.partyRole,
        submissionRound: a.submissionRound,
        isAutoRelease: a.isAutoRelease,
        snapshotHash: a.snapshotHash,
        evidenceBundleHash: a.evidenceBundleHash,
        attestationStatement: a.attestationStatement,
        acceptedAt: a.acceptedAt,
      })),
      disputes: contract.disputes.map((d) => ({
        id: d.id,
        status: d.status,
        resolutionType: d.resolutionType,
        contractorAwardGrossCents: d.contractorAwardGrossCents,
        vendorRefundCents: d.vendorRefundCents,
        resolutionSummary: d.resolutionSummary,
        resolvedAt: d.resolvedAt,
      })),
      ledgerJournal: contract.ledgerTransactions.map((tx) => ({
        id: tx.id,
        idempotencyKey: tx.idempotencyKey,
        transactionType: tx.transactionType,
        postedAt: tx.postedAt,
        entries: tx.entries.map((e) => ({
          accountCode: e.account.code,
          direction: e.direction,
          amountCents: e.amountCents,
        })),
      })),
      cryptographicVerification: auditVerification,
    };

    const filename = `TrustEscrow-Receipt-${contract.contractNumber}.json`;
    return new NextResponse(JSON.stringify(receipt, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
}
