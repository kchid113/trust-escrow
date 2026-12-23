import { applyContractTransition } from "@/domain/fsm/contract-fsm";
import type { ContractStatus, EscrowStatus } from "@/domain/fsm/states";
import { postEscrowRelease } from "@/domain/ledger/ledger-engine";
import { appendAuditEvent } from "@/domain/services/audit.service";
import { BusinessRuleError, NotFoundError } from "@/lib/errors";
import { prisma, type AppPrismaClient } from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";
import { authorizeContractAction } from "@/security/rbac";

export async function adjudicateEvidenceItem(
  session: SessionPayload,
  contractId: string,
  input:
    | { action: "ITEM_APPROVE"; submissionId: string }
    | {
        action: "ITEM_FLAG";
        submissionId: string;
        reasonCode: string;
        reviewNote: string;
      },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const contract = await db.contract.findUnique({ where: { id: contractId } });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }
  authorizeContractAction(session, "REVIEW_EVIDENCE", contract);

  if (contract.status !== "EVIDENCE_SUBMITTED") {
    throw new BusinessRuleError(
      "REVIEW_NOT_ACTIVE",
      "Evidence items can only be adjudicated while contract is EVIDENCE_SUBMITTED"
    );
  }

  const submission = await db.evidenceSubmission.findFirst({
    where: { id: input.submissionId, contractId },
  });
  if (!submission) {
    throw new NotFoundError("Evidence submission not found");
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.evidenceSubmission.update({
      where: { id: submission.id },
      data:
        input.action === "ITEM_APPROVE"
          ? {
              reviewStatus: "APPROVED",
              reviewedByUserId: session.userId,
              reviewedAt: new Date(),
              reviewReasonCode: null,
              reviewNote: null,
            }
          : {
              reviewStatus: "REVISION_REQUESTED",
              reviewedByUserId: session.userId,
              reviewedAt: new Date(),
              reviewReasonCode: input.reasonCode,
              reviewNote: input.reviewNote,
            },
    });

    await appendAuditEvent(tx, {
      organizationId: contract.vendorOrgId,
      contractId: contract.id,
      actorUserId: session.userId,
      actorType: "USER",
      action:
        input.action === "ITEM_APPROVE"
          ? "EVIDENCE_ITEM_APPROVED"
          : "EVIDENCE_ITEM_FLAGGED",
      entityType: "EvidenceSubmission",
      entityId: submission.id,
      ipAddressHash: options?.ipAddressHash,
      metadata:
        input.action === "ITEM_APPROVE"
          ? { submissionId: submission.id }
          : {
              submissionId: submission.id,
              reasonCode: input.reasonCode,
              reviewNote: input.reviewNote,
            },
    });

    return updated;
  });
}

export async function requestEvidenceRevision(
  session: SessionPayload,
  contractId: string,
  input: { expectedVersion: number; reasonSummary: string },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: { evidenceSubmissions: true },
  });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }
  authorizeContractAction(session, "REVIEW_EVIDENCE", contract);

  if (contract.currentSubmissionRound >= contract.maxRevisionRounds) {
    throw new BusinessRuleError(
      "MAX_REVISIONS_EXCEEDED",
      `Maximum revision rounds (${contract.maxRevisionRounds}) reached. Approve the evidence or open a formal dispute.`
    );
  }

  const flagged = contract.evidenceSubmissions.filter(
    (s) =>
      s.submissionRound === contract.currentSubmissionRound &&
      s.reviewStatus === "REVISION_REQUESTED"
  );
  if (flagged.length === 0) {
    throw new BusinessRuleError(
      "NO_FLAGGED_ITEMS",
      "Flag at least one specific evidence item with an explanation before requesting a revision"
    );
  }

  const rejectedItemIds = flagged.map((s) => s.evidentiaryItemId);

  return db.$transaction(async (tx) => {
    const rev = await tx.revisionRequest.create({
      data: {
        contractId: contract.id,
        submissionRound: contract.currentSubmissionRound,
        requestedByUserId: session.userId,
        reasonSummary: input.reasonSummary,
        rejectedItemIdsJson: JSON.stringify(rejectedItemIds),
        resubmitDueAt: new Date(Date.now() + 24 * 3600_000),
      },
    });

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event: "VENDOR_REQUEST_REVISION",
      actorType: "VENDOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      patch: { reviewDeadlineAt: null },
      auditMetadata: {
        revisionRequestId: rev.id,
        rejectedItemIds,
        reasonSummary: input.reasonSummary,
      },
    });

    return { contract: res.contract, revisionRequest: rev };
  });
}

/**
 * Dual-Party Acceptance & Atomic Escrow Release.
 * Credits CONTRACTOR_PAYABLE (+ PLATFORM_FEE if > 0) so the contractor can immediately withdraw to their bank.
 */
export async function acceptAndReleaseEscrow(
  session: SessionPayload,
  contractId: string,
  input: { expectedVersion: number; acceptedEvidenceBundleHash?: string },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: {
      snapshot: true,
      evidentiaryItems: true,
      evidenceSubmissions: { orderBy: { submissionRound: "desc" } },
      acceptances: true,
      disputes: { where: { status: { in: ["OPEN", "UNDER_REVIEW"] } } },
    },
  });
  if (!contract || !contract.snapshot) {
    throw new NotFoundError("Contract not found");
  }

  authorizeContractAction(session, "REVIEW_EVIDENCE", contract);

  if (contract.disputes.length > 0) {
    throw new BusinessRuleError(
      "ACTIVE_DISPUTE_EXISTS",
      "Cannot release escrow while an active dispute is open"
    );
  }

  const contractorAccept = contract.acceptances.find(
    (a) =>
      a.partyRole === "CONTRACTOR" &&
      a.submissionRound === contract.currentSubmissionRound
  );
  if (!contractorAccept) {
    throw new BusinessRuleError(
      "CONTRACTOR_ATTESTATION_MISSING",
      "Contractor completion attestation is required before vendor acceptance"
    );
  }

  if (
    input.acceptedEvidenceBundleHash &&
    input.acceptedEvidenceBundleHash !== contractorAccept.evidenceBundleHash
  ) {
    throw new BusinessRuleError(
      "BUNDLE_HASH_MISMATCH",
      "Submitted evidence bundle changed since page load; refresh and review again"
    );
  }

  // Enforce item-by-item approval gate
  for (const item of contract.evidentiaryItems) {
    if (!item.isRequired) continue;
    const latest = contract.evidenceSubmissions.find(
      (s) => s.evidentiaryItemId === item.id
    );
    if (!latest || latest.reviewStatus !== "APPROVED") {
      throw new BusinessRuleError(
        "ITEMS_NOT_ALL_APPROVED",
        `Required item "${item.label}" must be explicitly approved before releasing escrow`
      );
    }
  }

  return db.$transaction(async (tx) => {
    await tx.dualPartyAcceptance.create({
      data: {
        contractId: contract.id,
        submissionRound: contract.currentSubmissionRound,
        partyRole: "VENDOR",
        acceptedByUserId: session.userId,
        isAutoRelease: false,
        snapshotHash: contract.snapshot!.sha256Hash,
        evidenceBundleHash: contractorAccept.evidenceBundleHash,
        attestationStatement:
          "All required evidentiary items reviewed and accepted for dual-party escrow release.",
        ipAddressHash: options?.ipAddressHash ?? null,
      },
    });

    const release = await postEscrowRelease(tx, {
      contractId: contract.id,
      vendorOrgId: contract.vendorOrgId,
      contractorUserId: contract.contractorUserId,
      amountCents: contract.amountCents,
      platformFeeBps: contract.platformFeeBps,
      currency: contract.currency,
      metadata: {
        releaseReason: "DUAL_PARTY_ACCEPTANCE",
        evidenceBundleHash: contractorAccept.evidenceBundleHash,
      },
    });

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event: "VENDOR_FINAL_ACCEPT",
      actorType: "VENDOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      releaseReason: "DUAL_PARTY_ACCEPTANCE",
      patch: {
        completedAt: new Date(),
        reviewDeadlineAt: null,
      },
      auditMetadata: {
        acceptedEvidenceBundleHash: contractorAccept.evidenceBundleHash,
        ledgerTransactionId: release.transaction.id,
        contractorNetCents: release.contractorNetCents,
        platformFeeCents: release.platformFeeCents,
      },
    });

    return {
      contract: res.contract,
      ledgerTransactionId: release.transaction.id,
      contractorNetCents: release.contractorNetCents,
      platformFeeCents: release.platformFeeCents,
    };
  });
}

/**
 * SLA Anti-Hostage Auto-Release Worker.
 * Automatically releases expired EVIDENCE_SUBMITTED contracts with zero open disputes.
 * When `forceContractId` is passed (dev/demo "Simulate SLA Expiry"), fast-forwards that specific contract.
 */
export async function processExpiredReviewTimeouts(options?: {
  forceContractId?: string;
  db?: AppPrismaClient;
}) {
  const db = options?.db ?? prisma;
  const now = new Date();

  const candidates = await db.contract.findMany({
    where: options?.forceContractId
      ? {
          id: options.forceContractId,
          status: "EVIDENCE_SUBMITTED",
          escrowStatus: "FUNDED",
          autoReleaseEnabled: true,
        }
      : {
          status: "EVIDENCE_SUBMITTED",
          escrowStatus: "FUNDED",
          autoReleaseEnabled: true,
          reviewDeadlineAt: { lte: now },
        },
    include: {
      snapshot: true,
      acceptances: true,
      disputes: { where: { status: { in: ["OPEN", "UNDER_REVIEW"] } } },
    },
  });

  const releasedIds: string[] = [];

  for (const contract of candidates) {
    if (contract.disputes.length > 0 || !contract.snapshot) {
      continue;
    }
    const contractorAccept = contract.acceptances.find(
      (a) =>
        a.partyRole === "CONTRACTOR" &&
        a.submissionRound === contract.currentSubmissionRound
    );
    if (!contractorAccept) {
      continue;
    }

    await db.$transaction(async (tx) => {
      // Re-verify inside transaction to guard against simultaneous dispute or vendor approval
      const openDisputes = await tx.dispute.count({
        where: {
          contractId: contract.id,
          status: { in: ["OPEN", "UNDER_REVIEW"] },
        },
      });
      if (openDisputes > 0) return;

      await tx.dualPartyAcceptance.create({
        data: {
          contractId: contract.id,
          submissionRound: contract.currentSubmissionRound,
          partyRole: "VENDOR",
          acceptedByUserId: null,
          isAutoRelease: true,
          snapshotHash: contract.snapshot!.sha256Hash,
          evidenceBundleHash: contractorAccept.evidenceBundleHash,
          attestationStatement:
            "Automatic escrow release executed upon expiration of the contractual Vendor Review SLA window.",
        },
      });

      const release = await postEscrowRelease(tx, {
        contractId: contract.id,
        vendorOrgId: contract.vendorOrgId,
        contractorUserId: contract.contractorUserId,
        amountCents: contract.amountCents,
        platformFeeBps: contract.platformFeeBps,
        currency: contract.currency,
        metadata: {
          releaseReason: "AUTO_RELEASE_TIMEOUT",
          simulatedFastForward: Boolean(options?.forceContractId),
        },
      });

      await applyContractTransition({
        tx,
        contractId: contract.id,
        organizationId: contract.vendorOrgId,
        expectedFromStatus: "EVIDENCE_SUBMITTED",
        expectedEscrowStatus: "FUNDED",
        expectedVersion: contract.version,
        event: "AUTO_RELEASE_TIMEOUT",
        actorType: "SYSTEM_CRON",
        actorUserId: null,
        releaseReason: "AUTO_RELEASE_TIMEOUT",
        patch: {
          completedAt: new Date(),
          reviewDeadlineAt: null,
        },
        auditMetadata: {
          ledgerTransactionId: release.transaction.id,
          contractorNetCents: release.contractorNetCents,
          simulatedFastForward: Boolean(options?.forceContractId),
        },
      });

      releasedIds.push(contract.id);
    });
  }

  return { processedCount: releasedIds.length, releasedIds };
}
