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
    PENDING_CONTRACTOR_SIGNATURE: "Awaiting Driver Sign",
    AWAITING_FUNDING: "Signed · Awaiting Funding",
    FUNDING_IN_PROGRESS: "Funding Pending",
    ACTIVE_FUNDED: "Escrow Funded · In Progress",
    EVIDENCE_SUBMITTED: "Evidence Submitted · Review",
    REVISION_REQUESTED: "Revision Requested",
    DISPUTED: "Disputed · Arbiter Review",
    COMPLETED_RELEASED: "Completed & Released",
    RESOLVED_SPLIT: "Resolved (Split)",
    REFUNDED_TO_VENDOR: "Refunded to Vendor",
    CANCELLED_BEFORE_FUNDING: "Cancelled",
  };
  return labels[status] ?? status;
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
  if (diffMs <= 0) return "Expired (Auto-release eligible)";
  const hours = Math.floor(diffMs / 3600_000);
  const mins = Math.floor((diffMs % 3600_000) / 60_000);
  return `${hours}h ${mins}m remaining`;
}
