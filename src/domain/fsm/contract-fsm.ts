import {
  ForbiddenError,
  InvalidStateTransitionError,
  VersionConflictError,
} from "@/lib/errors";
import type { PrismaTxClient } from "@/lib/prisma";
import { appendAuditEvent } from "@/domain/services/audit.service";
import {
  TERMINAL_CONTRACT_STATUSES,
  TRANSITION_RULES,
  type ContractEvent,
  type ContractStatus,
  type EscrowStatus,
  type FsmActorType,
  type ReleaseReason,
  type TransitionRule,
} from "./states";

export interface EvaluateTransitionInput {
  fromStatus: ContractStatus;
  escrowStatus: EscrowStatus;
  event: ContractEvent;
  actorType: FsmActorType;
}

export interface EvaluatedTransition {
  rule: TransitionRule;
  toStatus: ContractStatus;
  nextEscrowStatus: EscrowStatus;
}

/**
 * Pure deterministic FSM guard evaluator.
 * Throws InvalidStateTransitionError or ForbiddenError on any illegal transition.
 */
export function evaluateContractTransition(
  input: EvaluateTransitionInput
): EvaluatedTransition {
  const { fromStatus, escrowStatus, event, actorType } = input;

  if (TERMINAL_CONTRACT_STATUSES.has(fromStatus)) {
    throw new InvalidStateTransitionError(
      fromStatus,
      event,
      `Contract is in terminal state "${fromStatus}" and cannot transition`
    );
  }

  const rule = TRANSITION_RULES.find(
    (r) => r.event === event && r.from.includes(fromStatus)
  );

  if (!rule) {
    throw new InvalidStateTransitionError(fromStatus, event);
  }

  if (!rule.allowedActors.includes(actorType)) {
    throw new ForbiddenError(
      `Actor "${actorType}" is not permitted to trigger "${event}"`,
      "FORBIDDEN",
      { fromStatus, event, actorType, allowedActors: rule.allowedActors }
    );
  }

  if (rule.requiredEscrowStatus && escrowStatus !== rule.requiredEscrowStatus) {
    throw new InvalidStateTransitionError(
      fromStatus,
      event,
      `Event "${event}" requires escrowStatus "${rule.requiredEscrowStatus}", got "${escrowStatus}"`,
      { escrowStatus, requiredEscrowStatus: rule.requiredEscrowStatus }
    );
  }

  return {
    rule,
    toStatus: rule.to,
    nextEscrowStatus: rule.nextEscrowStatus ?? escrowStatus,
  };
}

export interface ApplyTransitionParams {
  tx: PrismaTxClient;
  contractId: string;
  organizationId: string;
  expectedFromStatus: ContractStatus;
  expectedEscrowStatus: EscrowStatus;
  expectedVersion: number;
  event: ContractEvent;
  actorType: FsmActorType;
  actorUserId?: string | null;
  ipAddressHash?: string | null;
  releaseReason?: ReleaseReason;
  patch?: Record<string, unknown>;
  auditMetadata?: Record<string, unknown>;
}

/**
 * Atomically enforces FSM guard + optimistic version lock + hash-chained AuditEvent append.
 */
export async function applyContractTransition(params: ApplyTransitionParams) {
  const {
    tx,
    contractId,
    organizationId,
    expectedFromStatus,
    expectedEscrowStatus,
    expectedVersion,
    event,
    actorType,
    actorUserId,
    ipAddressHash,
    releaseReason,
    patch = {},
    auditMetadata = {},
  } = params;

  const evaluated = evaluateContractTransition({
    fromStatus: expectedFromStatus,
    escrowStatus: expectedEscrowStatus,
    event,
    actorType,
  });

  const updated = await tx.contract.updateMany({
    where: {
      id: contractId,
      status: expectedFromStatus,
      escrowStatus: expectedEscrowStatus,
      version: expectedVersion,
    },
    data: {
      ...patch,
      status: evaluated.toStatus,
      escrowStatus: evaluated.nextEscrowStatus,
      ...(releaseReason ? { releaseReason } : {}),
      version: { increment: 1 },
    },
  });

  if (updated.count !== 1) {
    throw new VersionConflictError("Contract", expectedVersion);
  }

  const auditActorType =
    actorType === "ARBITER"
      ? "ARBITER"
      : actorType === "SYSTEM_CRON"
        ? "SYSTEM_CRON"
        : actorType === "PAYMENT_WEBHOOK"
          ? "PAYMENT_WEBHOOK"
          : "USER";

  const auditEvent = await appendAuditEvent(tx, {
    organizationId,
    contractId,
    actorUserId: actorUserId ?? null,
    actorType: auditActorType,
    action: event,
    entityType: "Contract",
    entityId: contractId,
    fromState: expectedFromStatus,
    toState: evaluated.toStatus,
    ipAddressHash: ipAddressHash ?? null,
    metadata: {
      ...auditMetadata,
      escrowStatusFrom: expectedEscrowStatus,
      escrowStatusTo: evaluated.nextEscrowStatus,
      ...(releaseReason ? { releaseReason } : {}),
    },
  });

  const contract = await tx.contract.findUniqueOrThrow({
    where: { id: contractId },
  });

  return { contract, auditEvent, evaluated };
}
