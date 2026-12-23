import crypto from "crypto";
import { applyContractTransition } from "@/domain/fsm/contract-fsm";
import type { ContractStatus, EscrowStatus } from "@/domain/fsm/states";
import {
  postDisputeSplit,
  postEscrowFund,
  postEscrowRefund,
} from "@/domain/ledger/ledger-engine";
import { appendAuditEvent } from "@/domain/services/audit.service";
import { getPaymentRailProvider } from "@/lib/container";
import {
  BusinessRuleError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { prisma, type AppPrismaClient } from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";
import {
  generateBoardingPin,
  hashCanonicalJson,
  renderTemplateMarkdown,
  sha256Hex,
} from "@/security/crypto";
import { authorizeContractAction } from "@/security/rbac";

export async function createContractFromTemplate(
  session: SessionPayload,
  input: {
    templateVersionId: string;
    contractorUserId: string;
    title: string;
    amountCents: number;
    placeholderValues: Record<string, string | number | boolean>;
    jobMetadata?: Record<string, unknown>;
    sendImmediately?: boolean;
  },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  if (!session.vendorOrgId) {
    throw new BusinessRuleError(
      "VENDOR_ORG_REQUIRED",
      "Only vendor organization members can create contracts"
    );
  }

  const [org, tplVer, conn] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: session.vendorOrgId } }),
    db.contractTemplateVersion.findUnique({
      where: { id: input.templateVersionId },
      include: {
        template: true,
        requirementDefs: { orderBy: { sortOrder: "asc" } },
      },
    }),
    db.vendorContractorConnection.findFirst({
      where: {
        vendorOrgId: session.vendorOrgId,
        contractorUserId: input.contractorUserId,
        status: "ACTIVE",
      },
    }),
  ]);

  if (!tplVer || tplVer.template.organizationId !== session.vendorOrgId) {
    throw new NotFoundError("Template version not found");
  }
  if (!tplVer.isPublished) {
    throw new BusinessRuleError(
      "TEMPLATE_NOT_PUBLISHED",
      "Only published template versions can instantiate contracts"
    );
  }
  if (!conn) {
    throw new BusinessRuleError(
      "DRIVER_NOT_CONNECTED",
      "Selected driver is not actively connected to this vendor"
    );
  }

  const count = await db.contract.count({
    where: { vendorOrgId: session.vendorOrgId },
  });
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  const contractNumber = `MX-${1001 + count}-${suffix}`;

  const enrichedPlaceholders: Record<string, string | number | boolean> = {
    trip_code: contractNumber,
    fare_amount: `$${(input.amountCents / 100).toFixed(2)}`,
    ...input.placeholderValues,
  };

  return db.$transaction(async (tx) => {
    const contract = await tx.contract.create({
      data: {
        contractNumber,
        vendorOrgId: org.id,
        connectionId: conn.id,
        contractorUserId: input.contractorUserId,
        createdByUserId: session.userId,
        templateVersionId: tplVer.id,
        title: input.title,
        status: "DRAFT",
        escrowStatus: "UNFUNDED",
        currency: org.defaultCurrency,
        amountCents: input.amountCents,
        platformFeeBps: org.defaultPlatformFeeBps,
        placeholderValuesJson: JSON.stringify(enrichedPlaceholders),
        jobMetadataJson: JSON.stringify(input.jobMetadata ?? {}),
        reviewWindowHours: tplVer.defaultReviewWindowHours,
        maxRevisionRounds: tplVer.defaultMaxRevisions,
        autoReleaseEnabled: tplVer.defaultAutoRelease,
      },
    });

    const checklistItems = [];
    for (const def of tplVer.requirementDefs) {
      checklistItems.push(
        await tx.contractEvidentiaryItem.create({
          data: {
            contractId: contract.id,
            sourceRequirementDefId: def.id,
            code: def.code,
            label: def.label,
            instructions: def.instructions,
            stage: def.stage,
            requirementType: def.requirementType,
            isRequired: def.isRequired,
            sortOrder: def.sortOrder,
            configJson: def.configJson,
          },
        })
      );
    }

    await appendAuditEvent(tx, {
      organizationId: org.id,
      contractId: contract.id,
      actorUserId: session.userId,
      actorType: "USER",
      action: "CONTRACT_CREATED",
      entityType: "Contract",
      entityId: contract.id,
      toState: "DRAFT",
      ipAddressHash: options?.ipAddressHash,
      metadata: {
        contractNumber,
        templateVersionId: tplVer.id,
        amountCents: input.amountCents,
      },
    });

    if (input.sendImmediately !== false) {
      const renderedBodyMarkdown = renderTemplateMarkdown(
        tplVer.bodyMarkdown,
        enrichedPlaceholders
      );
      const checklistPayload = checklistItems.map((i) => ({
        code: i.code,
        label: i.label,
        instructions: i.instructions,
        stage: i.stage,
        requirementType: i.requirementType,
        isRequired: i.isRequired,
        sortOrder: i.sortOrder,
      }));
      const financialTerms = {
        currency: org.defaultCurrency,
        amountCents: input.amountCents,
        platformFeeBps: org.defaultPlatformFeeBps,
        reviewWindowHours: tplVer.defaultReviewWindowHours,
        maxRevisionRounds: tplVer.defaultMaxRevisions,
        autoReleaseEnabled: tplVer.defaultAutoRelease,
      };
      const sha256Hash = hashCanonicalJson({
        renderedBodyMarkdown,
        evidentiaryChecklist: checklistPayload,
        financialTerms,
      });

      await tx.contractSnapshot.create({
        data: {
          contractId: contract.id,
          templateId: tplVer.templateId,
          templateVersionId: tplVer.id,
          templateVersionNumber: tplVer.versionNumber,
          renderedBodyMarkdown,
          placeholderValuesJson: JSON.stringify(enrichedPlaceholders),
          evidentiaryChecklistJson: JSON.stringify(checklistPayload),
          financialTermsJson: JSON.stringify(financialTerms),
          sha256Hash,
        },
      });

      const transitioned = await applyContractTransition({
        tx,
        contractId: contract.id,
        organizationId: org.id,
        expectedFromStatus: "DRAFT",
        expectedEscrowStatus: "UNFUNDED",
        expectedVersion: contract.version,
        event: "SEND_FOR_SIGNATURE",
        actorType: "VENDOR",
        actorUserId: session.userId,
        ipAddressHash: options?.ipAddressHash,
        patch: { sentForSignatureAt: new Date() },
        auditMetadata: { snapshotSha256: sha256Hash },
      });

      return transitioned.contract;
    }

    return contract;
  });
}

export async function signContractAsContractor(
  session: SessionPayload,
  contractId: string,
  input: {
    expectedVersion: number;
    acceptedSnapshotSha256: string;
    signerName: string;
  },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: { snapshot: true, connection: true },
  });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }

  authorizeContractAction(session, "SIGN", contract);

  if (!contract.snapshot) {
    throw new BusinessRuleError(
      "SNAPSHOT_MISSING",
      "Contract snapshot must be frozen before signing"
    );
  }
  if (contract.snapshot.sha256Hash !== input.acceptedSnapshotSha256) {
    throw new BusinessRuleError(
      "SNAPSHOT_HASH_MISMATCH",
      "Provided snapshot hash does not match the frozen contract terms"
    );
  }

  const sigHash = sha256Hex(
    `${session.userId}:${input.signerName}:${contract.snapshot.sha256Hash}`
  );

  return db.$transaction(async (tx) => {
    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event: "CONTRACTOR_SIGN_ACCEPT",
      actorType: "CONTRACTOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      patch: {
        contractorSignedAt: new Date(),
        contractorSignatureHash: sigHash,
      },
      auditMetadata: {
        acceptedSnapshotSha256: input.acceptedSnapshotSha256,
        signerName: input.signerName,
        signatureHash: sigHash,
      },
    });
    return res.contract;
  });
}

export async function fundContractEscrow(
  session: SessionPayload,
  contractId: string,
  input: { expectedVersion: number },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const paymentRail = getPaymentRailProvider();

  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: { vendorOrg: true },
  });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }

  authorizeContractAction(session, "FUND", contract);

  if (contract.escrowStatus !== "UNFUNDED") {
    throw new BusinessRuleError(
      "ESCROW_ALREADY_FUNDED",
      "Contract escrow has already been funded"
    );
  }

  if (
    paymentRail.providerKey === "SIMULATED" &&
    contract.vendorOrg.demoBankBalanceCents < contract.amountCents
  ) {
    throw new BusinessRuleError(
      "INSUFFICIENT_VENDOR_FUNDS",
      `Insufficient simulated bank balance ($${(contract.vendorOrg.demoBankBalanceCents / 100).toFixed(2)} available, $${(contract.amountCents / 100).toFixed(2)} required). Add demo funds on your Wallet page.`
    );
  }

  const railIdempotencyKey = `RAIL_FUND:${contract.id}:v${input.expectedVersion}`;
  const intent = await paymentRail.createFundingIntent({
    contractId: contract.id,
    vendorOrgId: contract.vendorOrgId,
    externalCustomerRef: contract.vendorOrg.externalCustomerRef,
    amountCents: contract.amountCents,
    currency: contract.currency,
    idempotencyKey: railIdempotencyKey,
  });

  if (intent.status !== "SETTLED") {
    // Async rail path (Stripe Connect): transition to FUNDING_IN_PROGRESS and wait for webhook
    return db.$transaction(async (tx) => {
      await tx.paymentIntentRecord.create({
        data: {
          contractId: contract.id,
          provider: intent.provider,
          operationType: "FUNDING",
          idempotencyKey: railIdempotencyKey,
          externalRefId: intent.externalRefId,
          amountCents: contract.amountCents,
          currency: contract.currency,
          status: intent.status,
        },
      });
      const res = await applyContractTransition({
        tx,
        contractId: contract.id,
        organizationId: contract.vendorOrgId,
        expectedFromStatus: contract.status as ContractStatus,
        expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
        expectedVersion: input.expectedVersion,
        event: "INITIATE_FUNDING",
        actorType: "VENDOR",
        actorUserId: session.userId,
        ipAddressHash: options?.ipAddressHash,
        auditMetadata: { externalRefId: intent.externalRefId },
      });
      return {
        contract: res.contract,
        clientSecret: intent.clientSecret,
        boardingPin: null as string | null,
        ledgerTransactionId: null as string | null,
      };
    });
  }

  const { pin, pinHash, pinSalt } = generateBoardingPin();

  return db.$transaction(async (tx) => {
    // Atomically deduct from Vendor's local simulated bank account
    const bankDebit = await tx.organization.updateMany({
      where: {
        id: contract.vendorOrgId,
        demoBankBalanceCents: { gte: contract.amountCents },
      },
      data: { demoBankBalanceCents: { decrement: contract.amountCents } },
    });
    if (bankDebit.count !== 1) {
      throw new BusinessRuleError(
        "INSUFFICIENT_VENDOR_FUNDS",
        "Insufficient simulated bank balance to fund escrow"
      );
    }

    const { transaction } = await postEscrowFund(tx, {
      contractId: contract.id,
      vendorOrgId: contract.vendorOrgId,
      amountCents: contract.amountCents,
      currency: contract.currency,
      metadata: { externalRefId: intent.externalRefId },
    });

    await tx.paymentIntentRecord.create({
      data: {
        contractId: contract.id,
        ledgerTransactionId: transaction.id,
        provider: intent.provider,
        operationType: "FUNDING",
        idempotencyKey: railIdempotencyKey,
        externalRefId: intent.externalRefId,
        amountCents: contract.amountCents,
        currency: contract.currency,
        status: "SETTLED",
        settledAt: intent.settledAt ?? new Date(),
      },
    });

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event: "FUND_ESCROW_INSTANT",
      actorType: "VENDOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      patch: {
        fundedAt: new Date(),
        boardingPinHash: pinHash,
        boardingPinSalt: pinSalt,
        boardingPinAttempts: 0,
      },
      auditMetadata: {
        amountCents: contract.amountCents,
        ledgerTransactionId: transaction.id,
        railReferenceId: intent.externalRefId,
        boardingPinHash: pinHash,
      },
    });

    return {
      contract: res.contract,
      boardingPin: pin,
      ledgerTransactionId: transaction.id,
      railReferenceId: intent.externalRefId,
    };
  });
}

export async function cancelContract(
  session: SessionPayload,
  contractId: string,
  input: {
    expectedVersion: number;
    mode?: "PRE_FUNDING" | "MUTUAL_REFUND" | "LATE_CANCEL_SPLIT";
    lateCancelFeePercent?: number;
    reason?: string;
  },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const paymentRail = getPaymentRailProvider();
  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: {
      paymentIntents: {
        where: { operationType: "FUNDING", status: "SETTLED" },
        take: 1,
      },
      disputes: { where: { status: { in: ["OPEN", "UNDER_REVIEW"] } } },
    },
  });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }
  authorizeContractAction(session, "CANCEL_PRE_FUNDING", contract);

  const isVendor = session.vendorOrgId === contract.vendorOrgId;

  // Case 1: Pre-funding cancel
  if (
    ["DRAFT", "PENDING_CONTRACTOR_SIGNATURE", "AWAITING_FUNDING"].includes(
      contract.status
    )
  ) {
    const event =
      contract.status === "DRAFT"
        ? "CANCEL_DRAFT"
        : contract.status === "PENDING_CONTRACTOR_SIGNATURE"
          ? isVendor
            ? "VENDOR_WITHDRAW"
            : "CONTRACTOR_DECLINE"
          : "CANCEL_UNFUNDED";

    return db.$transaction(async (tx) => {
      const res = await applyContractTransition({
        tx,
        contractId: contract.id,
        organizationId: contract.vendorOrgId,
        expectedFromStatus: contract.status as ContractStatus,
        expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
        expectedVersion: input.expectedVersion,
        event,
        actorType: isVendor ? "VENDOR" : "CONTRACTOR",
        actorUserId: session.userId,
        ipAddressHash: options?.ipAddressHash,
        patch: {
          cancelledAt: new Date(),
          cancellationReason: input.reason ?? "Cancelled prior to funding",
        },
      });
      return res.contract;
    });
  }

  // Case 2: Funded cancellation (ACTIVE_FUNDED only, no open disputes)
  if (contract.status !== "ACTIVE_FUNDED" || contract.escrowStatus !== "FUNDED") {
    throw new ValidationError(
      `Contract in status "${contract.status}" cannot be cancelled directly; escalate to dispute instead`
    );
  }
  if (contract.disputes.length > 0) {
    throw new BusinessRuleError(
      "ACTIVE_DISPUTE_EXISTS",
      "Cannot cancel contract while a dispute is open"
    );
  }

  const fundingRef =
    contract.paymentIntents[0]?.externalRefId ?? `sim_pi_${contract.id}`;

  if (input.mode === "LATE_CANCEL_SPLIT") {
    if (!isVendor) {
      throw new BusinessRuleError(
        "VENDOR_REQUIRED",
        "Only the vendor can execute a late-cancellation kill-fee split"
      );
    }
    const feePct = input.lateCancelFeePercent ?? 25;
    const contractorAwardGrossCents = Math.floor(
      (contract.amountCents * feePct) / 100
    );
    const vendorRefundCents = contract.amountCents - contractorAwardGrossCents;

    const refundRes = await paymentRail.refundToVendor({
      contractId: contract.id,
      originalFundingRefId: fundingRef,
      amountCents: vendorRefundCents,
      currency: contract.currency,
      reason: "LATE_CANCEL_SPLIT",
      idempotencyKey: `RAIL_LATE_CANCEL:${contract.id}`,
    });

    return db.$transaction(async (tx) => {
      const split = await postDisputeSplit(tx, {
        contractId: contract.id,
        disputeId: "LATE_CANCEL",
        vendorOrgId: contract.vendorOrgId,
        contractorUserId: contract.contractorUserId,
        totalEscrowCents: contract.amountCents,
        contractorAwardGrossCents,
        vendorRefundCents,
        platformFeeBps: contract.platformFeeBps,
        currency: contract.currency,
        idempotencyKey: `LATE_CANCEL_SPLIT:${contract.id}`,
        metadata: { feePct, refundRef: refundRes.externalRefId },
      });

      await tx.organization.update({
        where: { id: contract.vendorOrgId },
        data: { demoBankBalanceCents: { increment: vendorRefundCents } },
      });

      const res = await applyContractTransition({
        tx,
        contractId: contract.id,
        organizationId: contract.vendorOrgId,
        expectedFromStatus: "ACTIVE_FUNDED",
        expectedEscrowStatus: "FUNDED",
        expectedVersion: input.expectedVersion,
        event: "LATE_CANCEL_SPLIT",
        actorType: "VENDOR",
        actorUserId: session.userId,
        ipAddressHash: options?.ipAddressHash,
        releaseReason: "LATE_CANCEL_SPLIT",
        patch: {
          cancelledAt: new Date(),
          completedAt: new Date(),
          cancellationReason:
            input.reason ??
            `Late cancellation (${feePct}% kill fee paid to contractor)`,
        },
        auditMetadata: {
          contractorAwardGrossCents,
          vendorRefundCents,
          ledgerTransactionId: split.transaction.id,
        },
      });
      return res.contract;
    });
  }

  // Default funded cancellation: 100% Mutual Cancel Refund to Vendor
  const refundRes = await paymentRail.refundToVendor({
    contractId: contract.id,
    originalFundingRefId: fundingRef,
    amountCents: contract.amountCents,
    currency: contract.currency,
    reason: "MUTUAL_CANCEL",
    idempotencyKey: `RAIL_CANCEL_REFUND:${contract.id}`,
  });

  return db.$transaction(async (tx) => {
    const refund = await postEscrowRefund(tx, {
      contractId: contract.id,
      vendorOrgId: contract.vendorOrgId,
      amountCents: contract.amountCents,
      currency: contract.currency,
      metadata: { refundRef: refundRes.externalRefId },
    });

    await tx.organization.update({
      where: { id: contract.vendorOrgId },
      data: { demoBankBalanceCents: { increment: contract.amountCents } },
    });

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: "ACTIVE_FUNDED",
      expectedEscrowStatus: "FUNDED",
      expectedVersion: input.expectedVersion,
      event: "MUTUAL_CANCEL_REFUND",
      actorType: isVendor ? "VENDOR" : "CONTRACTOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      releaseReason: "MUTUAL_CANCEL",
      patch: {
        cancelledAt: new Date(),
        completedAt: new Date(),
        cancellationReason: input.reason ?? "Mutual pre-trip cancellation",
      },
      auditMetadata: { ledgerTransactionId: refund.transaction.id },
    });
    return res.contract;
  });
}

export const cancelContractBeforeFunding = cancelContract;
