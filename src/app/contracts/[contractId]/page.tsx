import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { ContractRoomClient } from "@/components/ContractRoomClient";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";
import { isArbiterSession } from "@/security/rbac";

export default async function ContractRoomPage(props: {
  params: Promise<{ contractId: string }>;
}) {
  const session = await getOptionalSession();
  if (!session) {
    redirect("/");
  }

  const { contractId } = await props.params;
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
      acceptances: { orderBy: { acceptedAt: "asc" } },
      disputes: { orderBy: { createdAt: "desc" } },
      ledgerTransactions: {
        orderBy: { postedAt: "asc" },
        include: {
          entries: { include: { account: { select: { code: true } } } },
        },
      },
      auditEvents: {
        orderBy: { seq: "asc" },
        include: { actorUser: { select: { fullName: true } } },
      },
    },
  });

  if (!contract) {
    notFound();
  }

  const isVendor = session.vendorOrgId === contract.vendorOrgId;
  const isDriver = session.userId === contract.contractorUserId;
  const isArbiter = isArbiterSession(session);

  if (!isVendor && !isDriver && !isArbiter) {
    redirect("/");
  }

  const viewerRole = isArbiter ? "ARBITER" : isVendor ? "VENDOR" : "DRIVER";

  return (
    <AppShell
      user={{ ...session, orgName: isVendor ? contract.vendorOrg.name : null }}
      demoMode={isDemoSwitcherEnabled()}
    >
      <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading contract room...</div>}>
        <ContractRoomClient
          viewerRole={viewerRole}
          viewerName={session.fullName}
          demoMode={isDemoSwitcherEnabled()}
          contract={{
            id: contract.id,
            contractNumber: contract.contractNumber,
            title: contract.title,
            status: contract.status,
            escrowStatus: contract.escrowStatus,
            releaseReason: contract.releaseReason,
            amountCents: contract.amountCents,
            platformFeeBps: contract.platformFeeBps,
            version: contract.version,
            currentSubmissionRound: contract.currentSubmissionRound,
            maxRevisionRounds: contract.maxRevisionRounds,
            reviewDeadlineAt: contract.reviewDeadlineAt?.toISOString() ?? null,
            contractorSignedAt: contract.contractorSignedAt?.toISOString() ?? null,
            fundedAt: contract.fundedAt?.toISOString() ?? null,
            completedAt: contract.completedAt?.toISOString() ?? null,
            jobMetadataJson: contract.jobMetadataJson,
            vendorOrg: contract.vendorOrg,
            contractorUser: contract.contractorUser,
            snapshot: contract.snapshot
              ? {
                  renderedBodyMarkdown: contract.snapshot.renderedBodyMarkdown,
                  sha256Hash: contract.snapshot.sha256Hash,
                  frozenAt: contract.snapshot.frozenAt.toISOString(),
                }
              : null,
            evidentiaryItems: contract.evidentiaryItems.map((i) => ({
              id: i.id,
              code: i.code,
              label: i.label,
              instructions: i.instructions,
              stage: i.stage,
              requirementType: i.requirementType,
              isRequired: i.isRequired,
              evidenceSubmissions: i.evidenceSubmissions.map((s) => ({
                id: s.id,
                submissionRound: s.submissionRound,
                fileStorageKey: s.fileStorageKey,
                fileOriginalName: s.fileOriginalName,
                fileSha256: s.fileSha256,
                latitude: s.latitude,
                longitude: s.longitude,
                pinVerified: s.pinVerified,
                attestationAccepted: s.attestationAccepted,
                attestationText: s.attestationText,
                metadataJson: s.metadataJson,
                integrityFlagsJson: s.integrityFlagsJson,
                reviewStatus: s.reviewStatus,
                reviewReasonCode: s.reviewReasonCode,
                reviewNote: s.reviewNote,
                createdAt: s.createdAt.toISOString(),
              })),
            })),
            acceptances: contract.acceptances.map((a) => ({
              id: a.id,
              submissionRound: a.submissionRound,
              partyRole: a.partyRole,
              isAutoRelease: a.isAutoRelease,
              evidenceBundleHash: a.evidenceBundleHash,
              attestationStatement: a.attestationStatement,
              acceptedAt: a.acceptedAt.toISOString(),
            })),
            disputes: contract.disputes.map((d) => ({
              id: d.id,
              openedByRole: d.openedByRole,
              reasonCode: d.reasonCode,
              description: d.description,
              vendorStatement: d.vendorStatement,
              contractorStatement: d.contractorStatement,
              status: d.status,
              resolutionType: d.resolutionType,
              contractorAwardGrossCents: d.contractorAwardGrossCents,
              vendorRefundCents: d.vendorRefundCents,
              resolutionSummary: d.resolutionSummary,
              resolvedAt: d.resolvedAt?.toISOString() ?? null,
            })),
            ledgerTransactions: contract.ledgerTransactions.map((tx) => ({
              id: tx.id,
              transactionType: tx.transactionType,
              description: tx.description,
              postedAt: tx.postedAt.toISOString(),
              entries: tx.entries.map((e) => ({
                direction: e.direction,
                amountCents: e.amountCents,
                accountCode: e.account.code,
              })),
            })),
            auditEvents: contract.auditEvents.map((ev) => ({
              id: ev.id,
              seq: ev.seq,
              action: ev.action,
              actorType: ev.actorType,
              actorName: ev.actorUser?.fullName ?? null,
              fromState: ev.fromState,
              toState: ev.toState,
              eventHash: ev.eventHash,
              prevHash: ev.prevHash,
              createdAt: ev.createdAt.toISOString(),
            })),
          }}
        />
      </Suspense>
    </AppShell>
  );
}
