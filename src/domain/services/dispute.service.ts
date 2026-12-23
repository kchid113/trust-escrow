import { applyContractTransition } from "@/domain/fsm/contract-fsm";
import type { ContractStatus, EscrowStatus } from "@/domain/fsm/states";
import {
  postDisputeSplit,
  postEscrowRefund,
  postEscrowRelease,
} from "@/domain/ledger/ledger-engine";
import { getPaymentRailProvider } from "@/lib/container";
import { BusinessRuleError, NotFoundError } from "@/lib/errors";
import { prisma, type AppPrismaClient } from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";
import { authorizeContractAction } from "@/security/rbac";

export async function openContractDispute(
  session: SessionPayload,
  contractId: string,
  input: {
    expectedVersion: number;
    reasonCode: string;
    description: string;
  },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: {
      disputes: { where: { status: { in: ["OPEN", "UNDER_REVIEW"] } } },
    },
  });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }
  authorizeContractAction(session, "OPEN_DISPUTE", contract);

  if (contract.disputes.length > 0) {
    throw new BusinessRuleError(
      "DISPUTE_ALREADY_OPEN",
      "An active dispute is already open for this contract"
    );
  }

  const isVendor = session.vendorOrgId === contract.vendorOrgId;
  const arbiter = await db.user.findFirst({
    where: {
      platformRole: "ARBITER",
      id: { notIn: [session.userId, contract.contractorUserId] },
    },
  });

  return db.$transaction(async (tx) => {
    const dispute = await tx.dispute.create({
      data: {
        contractId: contract.id,
        openedByUserId: session.userId,
        openedByRole: isVendor ? "VENDOR" : "CONTRACTOR",
        reasonCode: input.reasonCode,
        description: input.description,
        vendorStatement: isVendor ? input.description : null,
        contractorStatement: isVendor ? null : input.description,
        status: "OPEN",
        assignedArbiterId: arbiter?.id ?? null,
      },
    });

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event: "OPEN_DISPUTE",
      actorType: isVendor ? "VENDOR" : "CONTRACTOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      patch: { reviewDeadlineAt: null }, // Freeze SLA immediately
      auditMetadata: {
        disputeId: dispute.id,
        reasonCode: input.reasonCode,
        openedByRole: dispute.openedByRole,
      },
    });

    return { contract: res.contract, dispute };
  });
}

export async function resolveDisputeAsArbiter(
  session: SessionPayload,
  disputeId: string,
  input: {
    expectedVersion: number;
    resolutionType: "FULL_RELEASE" | "FULL_REFUND" | "SPLIT";
    contractorAwardGrossCents: number;
    vendorRefundCents: number;
    resolutionSummary: string;
  },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const paymentRail = getPaymentRailProvider();

  const dispute = await db.dispute.findUnique({
    where: { id: disputeId },
    include: {
      contract: {
        include: {
          paymentIntents: {
            where: { operationType: "FUNDING", status: "SETTLED" },
            take: 1,
          },
        },
      },
    },
  });
  if (!dispute) {
    throw new NotFoundError("Dispute not found");
  }

  const contract = dispute.contract;
  authorizeContractAction(session, "RESOLVE_DISPUTE", contract);

  if (!["OPEN", "UNDER_REVIEW"].includes(dispute.status)) {
    throw new BusinessRuleError(
      "DISPUTE_ALREADY_RESOLVED",
      "This dispute has already been resolved"
    );
  }

  if (input.resolutionType === "FULL_RELEASE") {
    if (
      input.contractorAwardGrossCents !== contract.amountCents ||
      input.vendorRefundCents !== 0
    ) {
      throw new BusinessRuleError(
        "SPLIT_SUM_MISMATCH",
        "FULL_RELEASE must award 100% of escrowed amount to contractor and $0 refund"
      );
    }
  } else if (input.resolutionType === "FULL_REFUND") {
    if (
      input.vendorRefundCents !== contract.amountCents ||
      input.contractorAwardGrossCents !== 0
    ) {
      throw new BusinessRuleError(
        "SPLIT_SUM_MISMATCH",
        "FULL_REFUND must refund 100% of escrowed amount to vendor and $0 award"
      );
    }
  } else {
    if (
      input.contractorAwardGrossCents <= 0 ||
      input.vendorRefundCents <= 0 ||
      input.contractorAwardGrossCents + input.vendorRefundCents !==
        contract.amountCents
    ) {
      throw new BusinessRuleError(
        "SPLIT_SUM_MISMATCH",
        "SPLIT amounts must both be positive and sum exactly to the escrowed contract amount"
      );
    }
  }

  const fundingRef =
    contract.paymentIntents[0]?.externalRefId ?? `sim_pi_${contract.id}`;

  // Execute external refund rail instruction if vendor receives a refund
  let refundExternalRef: string | null = null;
  if (input.vendorRefundCents > 0) {
    const refundRes = await paymentRail.refundToVendor({
      contractId: contract.id,
      originalFundingRefId: fundingRef,
      amountCents: input.vendorRefundCents,
      currency: contract.currency,
      reason:
        input.resolutionType === "FULL_REFUND"
          ? "DISPUTE_FULL_REFUND"
          : "DISPUTE_SPLIT",
      idempotencyKey: `RAIL_REFUND:${contract.id}:${dispute.id}`,
    });
    refundExternalRef = refundRes.externalRefId;
  }

  return db.$transaction(async (tx) => {
    let ledgerTransactionId: string;
    let platformFeeCents = 0;

    if (input.resolutionType === "FULL_RELEASE") {
      const rel = await postEscrowRelease(tx, {
        contractId: contract.id,
        vendorOrgId: contract.vendorOrgId,
        contractorUserId: contract.contractorUserId,
        amountCents: contract.amountCents,
        platformFeeBps: contract.platformFeeBps,
        currency: contract.currency,
        idempotencyKey: `ARBITER_RELEASE:${contract.id}:${dispute.id}`,
        metadata: { disputeId: dispute.id },
      });
      ledgerTransactionId = rel.transaction.id;
      platformFeeCents = rel.platformFeeCents;
    } else if (input.resolutionType === "FULL_REFUND") {
      const ref = await postEscrowRefund(tx, {
        contractId: contract.id,
        vendorOrgId: contract.vendorOrgId,
        amountCents: contract.amountCents,
        currency: contract.currency,
        idempotencyKey: `ARBITER_REFUND:${contract.id}:${dispute.id}`,
        metadata: { disputeId: dispute.id, refundExternalRef },
      });
      ledgerTransactionId = ref.transaction.id;
      // Credit refunded cash back to Vendor's local simulated bank account
      await tx.organization.update({
        where: { id: contract.vendorOrgId },
        data: { demoBankBalanceCents: { increment: contract.amountCents } },
      });
    } else {
      const split = await postDisputeSplit(tx, {
        contractId: contract.id,
        disputeId: dispute.id,
        vendorOrgId: contract.vendorOrgId,
        contractorUserId: contract.contractorUserId,
        totalEscrowCents: contract.amountCents,
        contractorAwardGrossCents: input.contractorAwardGrossCents,
        vendorRefundCents: input.vendorRefundCents,
        platformFeeBps: contract.platformFeeBps,
        currency: contract.currency,
        metadata: { disputeId: dispute.id, refundExternalRef },
      });
      ledgerTransactionId = split.transaction.id;
      platformFeeCents = split.platformFeeCents;
      // Credit vendor's partial refund back to simulated bank account
      await tx.organization.update({
        where: { id: contract.vendorOrgId },
        data: { demoBankBalanceCents: { increment: input.vendorRefundCents } },
      });
    }

    if (input.vendorRefundCents > 0 && refundExternalRef) {
      await tx.paymentIntentRecord.create({
        data: {
          contractId: contract.id,
          provider: paymentRail.providerKey,
          operationType: "REFUND",
          idempotencyKey: `RAIL_REFUND:${contract.id}:${dispute.id}`,
          externalRefId: refundExternalRef,
          amountCents: input.vendorRefundCents,
          currency: contract.currency,
          status: "SETTLED",
          settledAt: new Date(),
        },
      });
    }

    const updatedDispute = await tx.dispute.update({
      where: { id: dispute.id },
      data: {
        status: "RESOLVED",
        assignedArbiterId: session.userId,
        resolutionType: input.resolutionType,
        contractorAwardGrossCents: input.contractorAwardGrossCents,
        vendorRefundCents: input.vendorRefundCents,
        platformFeeCents,
        resolutionSummary: input.resolutionSummary,
        resolvedAt: new Date(),
        version: { increment: 1 },
      },
    });

    const event =
      input.resolutionType === "FULL_RELEASE"
        ? "ARBITER_FULL_RELEASE"
        : input.resolutionType === "FULL_REFUND"
          ? "ARBITER_FULL_REFUND"
          : "ARBITER_SPLIT_RESOLUTION";
    const releaseReason =
      input.resolutionType === "FULL_RELEASE"
        ? "ARBITER_FULL_RELEASE"
        : input.resolutionType === "FULL_REFUND"
          ? "ARBITER_FULL_REFUND"
          : "ARBITER_SPLIT";

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event,
      actorType: "ARBITER",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      releaseReason,
      patch: { completedAt: new Date(), reviewDeadlineAt: null },
      auditMetadata: {
        disputeId: dispute.id,
        resolutionType: input.resolutionType,
        contractorAwardGrossCents: input.contractorAwardGrossCents,
        vendorRefundCents: input.vendorRefundCents,
        platformFeeCents,
        ledgerTransactionId,
      },
    });

    return {
      contract: res.contract,
      dispute: updatedDispute,
      ledgerTransactionId,
    };
  });
}
