export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    DRAFT: "Draft",
    PENDING_CONTRACTOR_SIGNATURE: "Waiting for Driver to Sign",
    AWAITING_FUNDING: "Signed · Waiting for Deposit",
    FUNDING_IN_PROGRESS: "Deposit Processing",
    ACTIVE_FUNDED: "Money Held · Trip Active",
    EVIDENCE_SUBMITTED: "Proof Submitted · Waiting for Approval",
    REVISION_REQUESTED: "Update Requested",
    DISPUTED: "In Dispute · Under Review",
    COMPLETED_RELEASED: "Paid Out",
    RESOLVED_SPLIT: "Settled (Split Payout)",
    REFUNDED_TO_VENDOR: "Refunded to Vendor",
    CANCELLED_BEFORE_FUNDING: "Cancelled",
  };
  return labels[status] ?? status;
}

export function formatRequirementType(type: string): string {
  const map: Record<string, string> = {
    GPS_TIMESTAMP: "Location Check-In",
    SIGNATURE_PIN: "Passenger Code or Signature",
    PHOTO: "Photo Proof",
    RECEIPT_DOCUMENT: "Receipt or Document",
    ATTESTATION: "Completion Confirmation",
  };
  return map[type] ?? type;
}

export function formatStage(stage: string): string {
  const map: Record<string, string> = {
    PICKUP: "At Pickup",
    IN_TRANSIT: "During Trip",
    DROPOFF: "At Drop-Off",
    POST_TRIP: "After Trip",
  };
  return map[stage] ?? stage;
}

export function formatReviewStatus(status: string): string {
  const map: Record<string, string> = {
    SUBMITTED: "Waiting for Review",
    APPROVED: "Approved",
    REVISION_REQUESTED: "Needs Update",
    REJECTED: "Flagged",
  };
  return map[status] ?? status;
}

export function formatReasonCode(code: string | null | undefined): string {
  if (!code) return "Issue";
  const map: Record<string, string> = {
    BLURRY_OR_UNREADABLE: "Blurry or unreadable photo",
    WRONG_LOCATION_OR_TIME: "Pickup/drop-off time or location issue",
    MISSING_VERIFICATION: "Missing confirmation",
    SCOPE_NOT_MET: "Trip terms not met",
    SUSPECTED_FRAUD: "Possible duplicate or invalid proof",
    EVIDENCE_INCOMPLETE: "Incomplete trip proof",
    UNFAIR_REJECTION: "Disagreement over review",
    NO_SHOW: "No-show reported",
    OTHER: "Other issue",
  };
  return map[code] ?? code;
}

export function formatIntegrityFlag(flag: string): string {
  const map: Record<string, string> = {
    DUPLICATE_ARTIFACT_CROSS_CONTRACT:
      "Warning: This exact photo was already submitted on another trip",
    GPS_OUTSIDE_ADVISORY_RADIUS:
      "Note: Check-in location was outside the expected pickup area",
  };
  return map[flag] ?? flag;
}

export function formatLedgerTxType(type: string): string {
  const map: Record<string, string> = {
    ESCROW_FUND: "Deposit Placed in Escrow",
    ESCROW_RELEASE: "Payment Released to Driver",
    CONTRACTOR_PAYOUT: "Cash Out to Driver's Bank",
    ESCROW_REFUND: "Refunded to Vendor",
    DISPUTE_SPLIT: "Split Settlement",
    PAYOUT_REVERSAL: "Payout Returned",
  };
  return map[type] ?? type;
}

export function formatAccountCode(code: string): string {
  if (code.startsWith("VENDOR_EXTERNAL:")) return "Vendor Bank";
  if (code.startsWith("ESCROW_HOLDING:")) return "Protected Escrow Hold";
  if (code.startsWith("CONTRACTOR_PAYABLE:")) return "Driver Payout Balance";
  if (code.startsWith("PLATFORM_FEE:")) return "Platform Fee";
  if (code.startsWith("CONTRACTOR_EXTERNAL:")) return "Driver Bank";
  return code;
}

export function formatAuditAction(action: string): string {
  const map: Record<string, string> = {
    CONTRACT_CREATED: "Contract created",
    SEND_FOR_SIGNATURE: "Contract sent to driver",
    CONTRACTOR_SIGN_ACCEPT: "Driver signed the contract",
    CONTRACTOR_DECLINE: "Driver declined the contract",
    VENDOR_WITHDRAW: "Vendor withdrew the contract",
    FUND_ESCROW_INSTANT: "Vendor deposited funds into escrow",
    EVIDENCE_UPLOADED: "Driver uploaded trip proof",
    SUBMIT_EVIDENCE_AND_ATTEST: "Driver submitted all proof for approval",
    RESUBMIT_EVIDENCE_AND_ATTEST: "Driver submitted updated proof",
    EVIDENCE_ITEM_APPROVED: "Vendor approved a proof item",
    EVIDENCE_ITEM_FLAGGED: "Vendor requested an update on a proof item",
    VENDOR_REQUEST_REVISION: "Vendor sent an update request to driver",
    VENDOR_FINAL_ACCEPT: "Vendor approved proof and released payment",
    AUTO_RELEASE_TIMEOUT: "Auto-paid driver after 48-hour review window",
    OPEN_DISPUTE: "Dispute opened for mediator review",
    ARBITER_FULL_RELEASE: "Mediator released full payment to driver",
    ARBITER_FULL_REFUND: "Mediator refunded full deposit to vendor",
    ARBITER_SPLIT_RESOLUTION: "Mediator issued a split settlement",
    MUTUAL_CANCEL_REFUND: "Trip cancelled (full refund to vendor)",
    LATE_CANCEL_SPLIT: "Late cancellation (25% fee paid to driver)",
  };
  return map[action] ?? action;
}

export function formatResolutionType(type: string | null | undefined): string {
  if (!type) return "";
  const map: Record<string, string> = {
    FULL_RELEASE: "Full Payment to Driver",
    FULL_REFUND: "Full Refund to Vendor",
    SPLIT: "Split Payout",
  };
  return map[type] ?? type;
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "ACTIVE_FUNDED":
    case "COMPLETED_RELEASED":
    case "APPROVED":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
    case "AWAITING_FUNDING":
    case "REVISION_REQUESTED":
    case "EVIDENCE_SUBMITTED":
      return "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
    case "DISPUTED":
    case "REJECTED":
      return "bg-rose-50 text-rose-700 ring-1 ring-rose-200";
    case "RESOLVED_SPLIT":
      return "bg-violet-50 text-violet-700 ring-1 ring-violet-200";
    default:
      return "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200";
  }
}

export function formatCountdown(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const diffMs = new Date(isoDate).getTime() - Date.now();
  if (diffMs <= 0) return "Ready to auto-pay";
  const hours = Math.floor(diffMs / 3600_000);
  const mins = Math.floor((diffMs % 3600_000) / 60_000);
  return `${hours}h ${mins}m left`;
}
