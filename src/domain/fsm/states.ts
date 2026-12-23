export const CONTRACT_STATUSES = [
  "DRAFT",
  "PENDING_CONTRACTOR_SIGNATURE",
  "AWAITING_FUNDING",
  "FUNDING_IN_PROGRESS",
  "ACTIVE_FUNDED",
  "EVIDENCE_SUBMITTED",
  "REVISION_REQUESTED",
  "DISPUTED",
  "COMPLETED_RELEASED",
  "RESOLVED_SPLIT",
  "REFUNDED_TO_VENDOR",
  "CANCELLED_BEFORE_FUNDING",
] as const;

export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const TERMINAL_CONTRACT_STATUSES: ReadonlySet<ContractStatus> = new Set([
  "COMPLETED_RELEASED",
  "RESOLVED_SPLIT",
  "REFUNDED_TO_VENDOR",
  "CANCELLED_BEFORE_FUNDING",
]);

export const ESCROW_STATUSES = [
  "UNFUNDED",
  "FUNDING_PENDING",
  "FUNDED",
  "RELEASED",
  "SPLIT_SETTLED",
  "REFUNDED",
] as const;

export type EscrowStatus = (typeof ESCROW_STATUSES)[number];

export const RELEASE_REASONS = [
  "DUAL_PARTY_ACCEPTANCE",
  "AUTO_RELEASE_TIMEOUT",
  "ARBITER_FULL_RELEASE",
  "ARBITER_SPLIT",
  "LATE_CANCEL_SPLIT",
  "ARBITER_FULL_REFUND",
  "MUTUAL_CANCEL",
  "DRIVER_NO_SHOW",
] as const;

export type ReleaseReason = (typeof RELEASE_REASONS)[number];

export const CONTRACT_EVENTS = [
  "SEND_FOR_SIGNATURE",
  "CANCEL_DRAFT",
  "CONTRACTOR_SIGN_ACCEPT",
  "CONTRACTOR_DECLINE",
  "VENDOR_WITHDRAW",
  "INITIATE_FUNDING",
  "FUND_ESCROW_INSTANT",
  "CANCEL_UNFUNDED",
  "FUNDING_SETTLED_WEBHOOK",
  "FUNDING_FAILED_WEBHOOK",
  "SUBMIT_EVIDENCE_AND_ATTEST",
  "MUTUAL_CANCEL_REFUND",
  "LATE_CANCEL_SPLIT",
  "VENDOR_REQUEST_REVISION",
  "RESUBMIT_EVIDENCE_AND_ATTEST",
  "VENDOR_FINAL_ACCEPT",
  "AUTO_RELEASE_TIMEOUT",
  "OPEN_DISPUTE",
  "WITHDRAW_DISPUTE_TO_REVIEW",
  "ARBITER_FULL_RELEASE",
  "ARBITER_FULL_REFUND",
  "ARBITER_SPLIT_RESOLUTION",
] as const;

export type ContractEvent = (typeof CONTRACT_EVENTS)[number];

export type FsmActorType =
  | "VENDOR"
  | "CONTRACTOR"
  | "ARBITER"
  | "SYSTEM_CRON"
  | "PAYMENT_WEBHOOK";

export interface TransitionRule {
  from: readonly ContractStatus[];
  event: ContractEvent;
  to: ContractStatus;
  allowedActors: readonly FsmActorType[];
  requiredEscrowStatus?: EscrowStatus;
  nextEscrowStatus?: EscrowStatus;
}

export const TRANSITION_RULES: readonly TransitionRule[] = [
  {
    from: ["DRAFT"],
    event: "SEND_FOR_SIGNATURE",
    to: "PENDING_CONTRACTOR_SIGNATURE",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "UNFUNDED",
  },
  {
    from: ["DRAFT"],
    event: "CANCEL_DRAFT",
    to: "CANCELLED_BEFORE_FUNDING",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "UNFUNDED",
  },
  {
    from: ["PENDING_CONTRACTOR_SIGNATURE"],
    event: "CONTRACTOR_SIGN_ACCEPT",
    to: "AWAITING_FUNDING",
    allowedActors: ["CONTRACTOR"],
    requiredEscrowStatus: "UNFUNDED",
  },
  {
    from: ["PENDING_CONTRACTOR_SIGNATURE"],
    event: "CONTRACTOR_DECLINE",
    to: "CANCELLED_BEFORE_FUNDING",
    allowedActors: ["CONTRACTOR"],
    requiredEscrowStatus: "UNFUNDED",
  },
  {
    from: ["PENDING_CONTRACTOR_SIGNATURE"],
    event: "VENDOR_WITHDRAW",
    to: "CANCELLED_BEFORE_FUNDING",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "UNFUNDED",
  },
  {
    from: ["AWAITING_FUNDING"],
    event: "INITIATE_FUNDING",
    to: "FUNDING_IN_PROGRESS",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "UNFUNDED",
    nextEscrowStatus: "FUNDING_PENDING",
  },
  {
    from: ["AWAITING_FUNDING"],
    event: "FUND_ESCROW_INSTANT",
    to: "ACTIVE_FUNDED",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "UNFUNDED",
    nextEscrowStatus: "FUNDED",
  },
  {
    from: ["AWAITING_FUNDING"],
    event: "CANCEL_UNFUNDED",
    to: "CANCELLED_BEFORE_FUNDING",
    allowedActors: ["VENDOR", "CONTRACTOR", "SYSTEM_CRON"],
    requiredEscrowStatus: "UNFUNDED",
  },
  {
    from: ["FUNDING_IN_PROGRESS"],
    event: "FUNDING_SETTLED_WEBHOOK",
    to: "ACTIVE_FUNDED",
    allowedActors: ["PAYMENT_WEBHOOK"],
    requiredEscrowStatus: "FUNDING_PENDING",
    nextEscrowStatus: "FUNDED",
  },
  {
    from: ["FUNDING_IN_PROGRESS"],
    event: "FUNDING_FAILED_WEBHOOK",
    to: "AWAITING_FUNDING",
    allowedActors: ["PAYMENT_WEBHOOK"],
    requiredEscrowStatus: "FUNDING_PENDING",
    nextEscrowStatus: "UNFUNDED",
  },
  {
    from: ["ACTIVE_FUNDED"],
    event: "SUBMIT_EVIDENCE_AND_ATTEST",
    to: "EVIDENCE_SUBMITTED",
    allowedActors: ["CONTRACTOR"],
    requiredEscrowStatus: "FUNDED",
  },
  {
    from: ["ACTIVE_FUNDED"],
    event: "MUTUAL_CANCEL_REFUND",
    to: "REFUNDED_TO_VENDOR",
    allowedActors: ["VENDOR", "CONTRACTOR"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "REFUNDED",
  },
  {
    from: ["ACTIVE_FUNDED"],
    event: "LATE_CANCEL_SPLIT",
    to: "RESOLVED_SPLIT",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "SPLIT_SETTLED",
  },
  {
    from: ["EVIDENCE_SUBMITTED"],
    event: "VENDOR_REQUEST_REVISION",
    to: "REVISION_REQUESTED",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "FUNDED",
  },
  {
    from: ["REVISION_REQUESTED"],
    event: "RESUBMIT_EVIDENCE_AND_ATTEST",
    to: "EVIDENCE_SUBMITTED",
    allowedActors: ["CONTRACTOR"],
    requiredEscrowStatus: "FUNDED",
  },
  {
    from: ["EVIDENCE_SUBMITTED"],
    event: "VENDOR_FINAL_ACCEPT",
    to: "COMPLETED_RELEASED",
    allowedActors: ["VENDOR"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "RELEASED",
  },
  {
    from: ["EVIDENCE_SUBMITTED"],
    event: "AUTO_RELEASE_TIMEOUT",
    to: "COMPLETED_RELEASED",
    allowedActors: ["SYSTEM_CRON"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "RELEASED",
  },
  {
    from: ["ACTIVE_FUNDED", "EVIDENCE_SUBMITTED", "REVISION_REQUESTED"],
    event: "OPEN_DISPUTE",
    to: "DISPUTED",
    allowedActors: ["VENDOR", "CONTRACTOR"],
    requiredEscrowStatus: "FUNDED",
  },
  {
    from: ["DISPUTED"],
    event: "WITHDRAW_DISPUTE_TO_REVIEW",
    to: "EVIDENCE_SUBMITTED",
    allowedActors: ["VENDOR", "CONTRACTOR"],
    requiredEscrowStatus: "FUNDED",
  },
  {
    from: ["DISPUTED"],
    event: "ARBITER_FULL_RELEASE",
    to: "COMPLETED_RELEASED",
    allowedActors: ["ARBITER"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "RELEASED",
  },
  {
    from: ["DISPUTED"],
    event: "ARBITER_FULL_REFUND",
    to: "REFUNDED_TO_VENDOR",
    allowedActors: ["ARBITER"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "REFUNDED",
  },
  {
    from: ["DISPUTED"],
    event: "ARBITER_SPLIT_RESOLUTION",
    to: "RESOLVED_SPLIT",
    allowedActors: ["ARBITER"],
    requiredEscrowStatus: "FUNDED",
    nextEscrowStatus: "SPLIT_SETTLED",
  },
];
