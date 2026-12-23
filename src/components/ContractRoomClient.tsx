"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import {
  formatAccountCode,
  formatAuditAction,
  formatCents,
  formatCountdown,
  formatIntegrityFlag,
  formatLedgerTxType,
  formatReasonCode,
  formatRequirementType,
  formatResolutionType,
  formatReviewStatus,
  formatStage,
  formatStatusLabel,
  statusBadgeClass,
} from "./format";

export interface ContractRoomData {
  id: string;
  contractNumber: string;
  title: string;
  status: string;
  escrowStatus: string;
  releaseReason: string | null;
  amountCents: number;
  platformFeeBps: number;
  version: number;
  currentSubmissionRound: number;
  maxRevisionRounds: number;
  reviewDeadlineAt: string | null;
  contractorSignedAt: string | null;
  fundedAt: string | null;
  completedAt: string | null;
  jobMetadataJson: string;
  vendorOrg: { id: string; name: string; demoBankBalanceCents: number };
  contractorUser: {
    id: string;
    fullName: string;
    email: string;
    vehicleInfo: string | null;
  };
  snapshot: {
    renderedBodyMarkdown: string;
    sha256Hash: string;
    frozenAt: string;
  } | null;
  evidentiaryItems: Array<{
    id: string;
    code: string;
    label: string;
    instructions: string;
    stage: string;
    requirementType: string;
    isRequired: boolean;
    evidenceSubmissions: Array<{
      id: string;
      submissionRound: number;
      fileStorageKey: string | null;
      fileOriginalName: string | null;
      fileSha256: string | null;
      latitude: number | null;
      longitude: number | null;
      pinVerified: boolean | null;
      attestationAccepted: boolean | null;
      attestationText: string | null;
      metadataJson: string;
      integrityFlagsJson: string;
      reviewStatus: string;
      reviewReasonCode: string | null;
      reviewNote: string | null;
      createdAt: string;
    }>;
  }>;
  acceptances: Array<{
    id: string;
    submissionRound: number;
    partyRole: string;
    isAutoRelease: boolean;
    evidenceBundleHash: string;
    attestationStatement: string;
    acceptedAt: string;
  }>;
  disputes: Array<{
    id: string;
    openedByRole: string;
    reasonCode: string;
    description: string;
    vendorStatement: string | null;
    contractorStatement: string | null;
    status: string;
    resolutionType: string | null;
    contractorAwardGrossCents: number | null;
    vendorRefundCents: number | null;
    resolutionSummary: string | null;
    resolvedAt: string | null;
  }>;
  ledgerTransactions: Array<{
    id: string;
    transactionType: string;
    description: string;
    postedAt: string;
    entries: Array<{
      direction: string;
      amountCents: number;
      accountCode: string;
    }>;
  }>;
  auditEvents: Array<{
    id: string;
    seq: number | null;
    action: string;
    actorType: string;
    actorName: string | null;
    fromState: string | null;
    toState: string | null;
    eventHash: string;
    prevHash: string;
    createdAt: string;
  }>;
}

interface Props {
  contract: ContractRoomData;
  viewerRole: "VENDOR" | "DRIVER" | "ARBITER";
  viewerName: string;
  demoMode: boolean;
}

type TabKey = "checklist" | "agreement" | "ledger" | "dispute" | "audit";

export function ContractRoomClient({
  contract,
  viewerRole,
  viewerName,
  demoMode,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as TabKey) || "checklist";
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [revealedPin, setRevealedPin] = useState<string | null>(
    contract.contractNumber === "MX-1002" ? "482917" : null
  );

  // Interactive form states
  const [signerName, setSignerName] = useState(viewerName);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [signatureModeItemId, setSignatureModeItemId] = useState<string | null>(
    null
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const [flagNotes, setFlagNotes] = useState<Record<string, string>>({});
  const [flaggingItemId, setFlaggingItemId] = useState<string | null>(null);
  const [disputeDesc, setDisputeDesc] = useState("");
  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [auditVerify, setAuditVerify] = useState<{
    valid: boolean;
    checkedEvents: number;
    checkedFiles: number;
    reason?: string;
  } | null>(null);

  // Mediator ruling state
  const [resolutionType, setResolutionType] = useState<
    "FULL_RELEASE" | "SPLIT" | "FULL_REFUND"
  >("SPLIT");
  const [splitDriverDollars, setSplitDriverDollars] = useState(
    ((contract.amountCents * 0.85) / 100).toFixed(2)
  );
  const [rulingSummary, setRulingSummary] = useState(
    "Reviewed the trip contract and airport security delay notice. Splitting the fare fairly between both sides."
  );

  const jobMeta = JSON.parse(contract.jobMetadataJson || "{}") as {
    pickupLatLng?: { lat: number; lng: number };
    dropoffLatLng?: { lat: number; lng: number };
  };

  async function apiCall(
    url: string,
    init: RequestInit,
    successMessage: string
  ) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(url, init);
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error?.message ?? "Something went wrong",
        });
        return null;
      }
      setBanner({ type: "success", text: successMessage });
      router.refresh();
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function handleDriverSign() {
    if (!contract.snapshot) return;
    await apiCall(
      `/api/v1/contracts/${contract.id}/sign`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: contract.version,
          acceptedSnapshotSha256: contract.snapshot.sha256Hash,
          signerName,
        }),
      },
      "You signed the agreement! Waiting for the vendor to deposit the trip fare."
    );
  }

  async function handleVendorFund() {
    const data = await apiCall(
      `/api/v1/contracts/${contract.id}/fund`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: contract.version }),
      },
      `Deposited ${formatCents(contract.amountCents)} safely on hold! The driver can now start the trip.`
    );
    if (data?.boardingPin) {
      setRevealedPin(data.boardingPin);
    }
  }

  async function handleDemoGpsCapture(itemId: string, stage: string) {
    const coords =
      stage === "PICKUP"
        ? jobMeta.pickupLatLng ?? { lat: 40.7769, lng: -73.874 }
        : jobMeta.dropoffLatLng ?? { lat: 40.7536, lng: -74.0005 };
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evidentiaryItemId: itemId,
          latitude: coords.lat,
          longitude: coords.lng,
          gpsAccuracyMeters: 10,
        }),
      },
      "Location check-in saved and confirmed!"
    );
  }

  async function handlePinVerify(itemId: string) {
    const pin = (pinInputs[itemId] ?? "").trim();
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evidentiaryItemId: itemId,
          boardingPin: pin,
        }),
      },
      "Passenger pickup code confirmed!"
    );
  }

  async function handleSignatureSubmit(itemId: string) {
    const dataUrl =
      canvasRef.current?.toDataURL("image/png") ??
      `data:image/png;base64,signature-${contract.contractNumber}-${Date.now()}`;
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evidentiaryItemId: itemId,
          signatureDataUrl: dataUrl,
        }),
      },
      "Passenger signature saved!"
    );
    setSignatureModeItemId(null);
  }

  async function handleCancelContract(
    mode: "PRE_FUNDING" | "MUTUAL_REFUND" | "LATE_CANCEL_SPLIT"
  ) {
    await apiCall(
      `/api/v1/contracts/${contract.id}/cancel`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: contract.version,
          mode,
          lateCancelFeePercent: 25,
          reason:
            mode === "LATE_CANCEL_SPLIT"
              ? "Late cancellation (25% fee paid to driver, 75% refunded to vendor)"
              : mode === "MUTUAL_REFUND"
                ? "Mutual pre-trip cancellation (full refund to vendor)"
                : "Cancelled before deposit",
        }),
      },
      mode === "LATE_CANCEL_SPLIT"
        ? "Late cancel settled: 25% paid to the driver and 75% refunded to your demo bank!"
        : mode === "MUTUAL_REFUND"
          ? "Trip cancelled and 100% refunded to your demo bank!"
          : "Trip cancelled before deposit."
    );
  }

  async function handleFileUpload(itemId: string, file: File) {
    const fd = new FormData();
    fd.append("evidentiaryItemId", itemId);
    fd.append("file", file);
    fd.append("caption", "Uploaded via TrustEscrow");
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence`,
      { method: "POST", body: fd },
      `Uploaded ${file.name} and verified file integrity!`
    );
  }

  async function handleGenerateDemoReceiptPhoto(itemId: string) {
    const nonce = new TextEncoder().encode(
      `METROEXEC-RECEIPT-${contract.contractNumber}-${Date.now()}`
    );
    const jpegHeader = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const combined = new Uint8Array(jpegHeader.length + nonce.length + 2);
    combined.set(jpegHeader, 0);
    combined.set(nonce, jpegHeader.length);
    combined.set([0xff, 0xd9], jpegHeader.length + nonce.length);
    const file = new File(
      [combined],
      `${contract.contractNumber.toLowerCase()}-receipt-v${contract.currentSubmissionRound + (contract.status === "REVISION_REQUESTED" ? 1 : 0)}.jpg`,
      { type: "image/jpeg" }
    );
    await handleFileUpload(itemId, file);
  }

  async function handleAttestationCheck(itemId: string) {
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evidentiaryItemId: itemId,
          attestationAccepted: true,
          attestationText:
            "I confirm the trip was completed safely as agreed and all uploaded proof is genuine.",
        }),
      },
      "Trip completion confirmed!"
    );
  }

  async function handleSubmitBundle() {
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence/submit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: contract.version,
          attestationStatement:
            "I confirm that I completed the trip and all submitted proof is genuine.",
        }),
      },
      "All proof sent to the vendor for approval! If they don't respond within 48 hours, you'll be paid automatically."
    );
  }

  async function handleApproveItem(submissionId: string) {
    await apiCall(
      `/api/v1/contracts/${contract.id}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ITEM_APPROVE", submissionId }),
      },
      "Proof item approved."
    );
  }

  async function handleFlagItem(submissionId: string) {
    const note =
      flagNotes[submissionId]?.trim() ||
      "The photo is blurry—please upload a clearer copy.";
    await apiCall(
      `/api/v1/contracts/${contract.id}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ITEM_FLAG",
          submissionId,
          reasonCode: "BLURRY_OR_UNREADABLE",
          reviewNote: note,
        }),
      },
      "Note saved. Click 'Ask Driver for Updates' below to send it."
    );
    setFlaggingItemId(null);
  }

  async function handleRequestRevision() {
    await apiCall(
      `/api/v1/contracts/${contract.id}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST_REVISION",
          expectedVersion: contract.version,
          reasonSummary: "Please upload an updated copy of the flagged item(s).",
        }),
      },
      "Update requested! The 48-hour auto-pay timer is paused while the driver updates the proof."
    );
  }

  async function handleFinalRelease() {
    const latestDriverAccept = [...contract.acceptances]
      .reverse()
      .find((a) => a.partyRole === "CONTRACTOR");
    await apiCall(
      `/api/v1/contracts/${contract.id}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "FINAL_ACCEPT",
          expectedVersion: contract.version,
          acceptedEvidenceBundleHash: latestDriverAccept?.evidenceBundleHash,
        }),
      },
      `Approved! ${formatCents(contract.amountCents)} has been sent to ${contract.contractorUser.fullName}'s payout balance.`
    );
  }

  async function handleSimulateSlaExpiry() {
    await apiCall(
      "/api/internal/cron/timeouts",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceContractId: contract.id }),
      },
      "48-hour review timer fast-forwarded! Held funds were automatically paid out to the driver."
    );
  }

  async function handleOpenDispute() {
    await apiCall(
      `/api/v1/contracts/${contract.id}/disputes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: contract.version,
          reasonCode: "UNFAIR_REJECTION",
          description:
            disputeDesc.trim() ||
            "Requesting a neutral mediator to review the trip proof and agreement.",
        }),
      },
      "Dispute opened. Payment is paused safely on hold while a mediator reviews both sides."
    );
    setShowDisputeForm(false);
    setTab("dispute");
  }

  async function handleArbiterResolve(disputeId: string) {
    let contractorAwardGrossCents = contract.amountCents;
    let vendorRefundCents = 0;
    if (resolutionType === "FULL_REFUND") {
      contractorAwardGrossCents = 0;
      vendorRefundCents = contract.amountCents;
    } else if (resolutionType === "SPLIT") {
      contractorAwardGrossCents = Math.round(
        parseFloat(splitDriverDollars || "0") * 100
      );
      vendorRefundCents = contract.amountCents - contractorAwardGrossCents;
    }

    await apiCall(
      `/api/v1/disputes/${disputeId}/resolve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: contract.version,
          resolutionType,
          contractorAwardGrossCents,
          vendorRefundCents,
          resolutionSummary: rulingSummary,
        }),
      },
      "Decision confirmed! Funds have been distributed according to your ruling."
    );
  }

  async function handleVerifyAuditChain() {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/contracts/${contract.id}/audit/verify`);
      const data = await res.json();
      setAuditVerify(data);
    } finally {
      setBusy(false);
    }
  }

  const timerText = formatCountdown(contract.reviewDeadlineAt);
  const requiredItems = contract.evidentiaryItems.filter((i) => i.isRequired);
  const allApproved =
    requiredItems.length > 0 &&
    requiredItems.every(
      (item) => item.evidenceSubmissions[0]?.reviewStatus === "APPROVED"
    );
  const anyFlagged = requiredItems.some(
    (item) =>
      item.evidenceSubmissions[0]?.reviewStatus === "REVISION_REQUESTED"
  );
  const activeDispute = contract.disputes[0] ?? null;

  async function switchDemoAccount(email: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/v1/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  // Visual 5-stage progress calculation
  const progressStepIndex = (() => {
    switch (contract.status) {
      case "DRAFT":
      case "PENDING_CONTRACTOR_SIGNATURE":
        return 1;
      case "AWAITING_FUNDING":
      case "FUNDING_IN_PROGRESS":
        return 2;
      case "ACTIVE_FUNDED":
        return 3;
      case "EVIDENCE_SUBMITTED":
      case "REVISION_REQUESTED":
      case "DISPUTED":
        return 4;
      case "COMPLETED_RELEASED":
      case "RESOLVED_SPLIT":
      case "REFUNDED_TO_VENDOR":
        return 5;
      default:
        return 1;
    }
  })();

  const progressSteps = [
    { num: 1, label: "Terms Sent" },
    { num: 2, label: "Driver Signed" },
    { num: 3, label: "Money Held" },
    { num: 4, label: "Proof Review" },
    { num: 5, label: "Paid Out" },
  ];

  // Guided "Whose turn is it?" hint when viewing from the waiting side
  const waitingGuide: {
    title: string;
    body: string;
    switchEmail?: string;
    switchLabel?: string;
  } | null = (() => {
    if (
      viewerRole === "VENDOR" &&
      contract.status === "PENDING_CONTRACTOR_SIGNATURE"
    ) {
      return {
        title: `Waiting for ${contract.contractorUser.fullName} to sign`,
        body: "Before you deposit any money, the driver reviews these exact terms and the required proof checklist so both sides agree upfront.",
        switchEmail: contract.contractorUser.email,
        switchLabel: `Switch to ${contract.contractorUser.fullName} (Driver) to sign →`,
      };
    }
    if (viewerRole === "DRIVER" && contract.status === "AWAITING_FUNDING") {
      return {
        title: `Waiting for ${contract.vendorOrg.name} to deposit ${formatCents(contract.amountCents)}`,
        body: "You've signed! Now the vendor locks the fare in TrustEscrow before you start driving so your pay is guaranteed.",
        switchEmail: "sarah@metroexec.com",
        switchLabel: "Switch to Sarah Chen (Vendor) to deposit fare →",
      };
    }
    if (viewerRole === "VENDOR" && contract.status === "ACTIVE_FUNDED") {
      return {
        title: `Waiting for ${contract.contractorUser.fullName} to finish the trip & upload proof`,
        body: "Your deposit is safely on hold. Once the driver submits pickup check-in, passenger code, and receipt photo, you'll be able to review and approve payment.",
        switchEmail: contract.contractorUser.email,
        switchLabel: `Switch to ${contract.contractorUser.fullName} (Driver) to upload proof →`,
      };
    }
    if (viewerRole === "DRIVER" && contract.status === "EVIDENCE_SUBMITTED") {
      return {
        title: `Waiting for ${contract.vendorOrg.name} to approve your proof`,
        body: "The vendor checks each proof item to release your pay. If they don't respond within 48 hours, TrustEscrow pays you automatically.",
        switchEmail: "sarah@metroexec.com",
        switchLabel: "Switch to Sarah Chen (Vendor) to approve & pay →",
      };
    }
    if (viewerRole === "VENDOR" && contract.status === "REVISION_REQUESTED") {
      return {
        title: `Waiting for ${contract.contractorUser.fullName} to upload updated proof`,
        body: "The 48-hour auto-pay timer is paused while the driver replaces the flagged item.",
        switchEmail: contract.contractorUser.email,
        switchLabel: `Switch to ${contract.contractorUser.fullName} (Driver) to fix proof →`,
      };
    }
    if (viewerRole !== "ARBITER" && contract.status === "DISPUTED") {
      return {
        title: "A neutral Dispute Mediator is reviewing this trip",
        body: "Payment is safely paused while the mediator reads the locked agreement, uploaded proof, and both sides' notes.",
        switchEmail: "arbiter@trustescrow.test",
        switchLabel: "Switch to Devon Park (Mediator) to settle dispute →",
      };
    }
    return null;
  })();

  return (
    <div className="space-y-6">
      {/* Visual 5-Step Progress Stepper */}
      {contract.status !== "CANCELLED_BEFORE_FUNDING" && (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
          <div className="grid grid-cols-5 gap-2">
            {progressSteps.map((s) => {
              const done = progressStepIndex > s.num || progressStepIndex === 5;
              const current = progressStepIndex === s.num && progressStepIndex < 5;
              return (
                <div key={s.num} className="flex flex-col items-center text-center">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      done
                        ? "bg-emerald-600 text-white"
                        : current
                          ? "bg-slate-900 text-white ring-4 ring-slate-200"
                          : "bg-slate-100 text-slate-400"
                    }`}
                  >
                    {done ? "✓" : s.num}
                  </div>
                  <span
                    className={`mt-1.5 text-[11px] font-semibold ${
                      done
                        ? "text-emerald-700"
                        : current
                          ? "text-slate-900"
                          : "text-slate-400"
                    }`}
                  >
                    {s.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-slate-500">
                {contract.contractNumber}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(contract.status)}`}
              >
                {formatStatusLabel(contract.status)}
              </span>
              {contract.escrowStatus === "FUNDED" && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                  {formatCents(contract.amountCents)} Safely Held
                </span>
              )}
              {timerText && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                  Auto-pays in {timerText}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              {contract.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Vendor: <strong>{contract.vendorOrg.name}</strong> · Driver:{" "}
              <strong>{contract.contractorUser.fullName}</strong> · Trip Fare:{" "}
              <span className="font-mono font-bold text-slate-900">
                {formatCents(contract.amountCents)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              "COMPLETED_RELEASED",
              "RESOLVED_SPLIT",
              "REFUNDED_TO_VENDOR",
            ].includes(contract.status) && (
              <a
                href={`/api/v1/contracts/${contract.id}/receipt`}
                className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Download Receipt
              </a>
            )}
            {viewerRole === "VENDOR" && contract.status === "ACTIVE_FUNDED" && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelContract("MUTUAL_REFUND")}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel Trip (Full Refund)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelContract("LATE_CANCEL_SPLIT")}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Late Cancel (Pay Driver 25%)
                </button>
              </>
            )}
            {viewerRole !== "ARBITER" &&
              ["DRAFT", "PENDING_CONTRACTOR_SIGNATURE", "AWAITING_FUNDING"].includes(
                contract.status
              ) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelContract("PRE_FUNDING")}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel Trip
                </button>
              )}
            {demoMode && contract.status === "EVIDENCE_SUBMITTED" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSimulateSlaExpiry()}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Demo: Fast-Forward 48h (Auto-Pay)
              </button>
            )}
            {viewerRole !== "ARBITER" &&
              ["ACTIVE_FUNDED", "EVIDENCE_SUBMITTED", "REVISION_REQUESTED"].includes(
                contract.status
              ) && (
                <button
                  type="button"
                  onClick={() => setShowDisputeForm((v) => !v)}
                  className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Report a Problem
                </button>
              )}
          </div>
        </div>

        {/* Feedback Banner */}
        {banner && (
          <div
            className={`mt-4 rounded-lg px-4 py-3 text-sm font-medium ${
              banner.type === "success"
                ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                : "bg-rose-50 text-rose-800 ring-1 ring-rose-200"
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* Passenger Pickup Code Banner */}
        {revealedPin && contract.status === "ACTIVE_FUNDED" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
            <div>
              <strong>Passenger Pickup Code:</strong>{" "}
              <span className="ml-1 rounded bg-white px-2 py-0.5 font-mono text-sm font-bold tracking-widest text-indigo-950 ring-1 ring-indigo-300">
                {revealedPin}
              </span>
            </div>
            <span className="text-indigo-700">
              Share this code with the passenger—the driver enters it at pickup
              to confirm boarding.
            </span>
          </div>
        )}

        {/* Guided Next Step Banner when waiting on the other side */}
        {waitingGuide && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3.5">
            <div>
              <div className="text-sm font-bold text-sky-950">
                {waitingGuide.title}
              </div>
              <p className="mt-0.5 text-xs text-sky-900/90">
                {waitingGuide.body}
              </p>
            </div>
            {demoMode && waitingGuide.switchEmail && waitingGuide.switchLabel && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void switchDemoAccount(waitingGuide.switchEmail!)}
                className="rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {waitingGuide.switchLabel}
              </button>
            )}
          </div>
        )}

        {/* Contextual Action: Driver Sign */}
        {viewerRole === "DRIVER" &&
          contract.status === "PENDING_CONTRACTOR_SIGNATURE" && (
            <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
              <div className="text-sm font-bold text-indigo-950">
                Review &amp; Sign This Trip Agreement
              </div>
              <p className="mt-1 text-xs text-indigo-800">
                Check the contract terms and required proof below. Once signed,
                the terms are locked and cannot be changed by either side.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Your Full Name"
                  className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDriverSign()}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  Agree &amp; Sign
                </button>
              </div>
            </div>
          )}

        {/* Contextual Action: Vendor Deposit */}
        {viewerRole === "VENDOR" && contract.status === "AWAITING_FUNDING" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div>
              <div className="text-sm font-bold text-emerald-950">
                Driver Signed — Ready to Deposit{" "}
                {formatCents(contract.amountCents)}
              </div>
              <p className="mt-0.5 text-xs text-emerald-800">
                Your Demo Bank Balance:{" "}
                <strong className="font-mono">
                  {formatCents(contract.vendorOrg.demoBankBalanceCents)}
                </strong>{" "}
                · Your deposit stays safely on hold until the trip is finished
                and approved.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleVendorFund()}
              className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Deposit {formatCents(contract.amountCents)} to Start Trip
            </button>
          </div>
        )}

        {/* Report a Problem / Dispute Form */}
        {showDisputeForm && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
            <div className="text-sm font-bold text-rose-900">
              Report a Problem (Pauses Payment for Mediator Review)
            </div>
            <textarea
              rows={3}
              value={disputeDesc}
              onChange={(e) => setDisputeDesc(e.target.value)}
              placeholder="Explain what happened so a neutral mediator can review both sides..."
              className="mt-2 w-full rounded-lg border border-rose-300 bg-white p-2.5 text-sm"
            />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOpenDispute()}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
              >
                Send to Mediator
              </button>
              <button
                type="button"
                onClick={() => setShowDisputeForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 5-Tab Navigation */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            ["checklist", "1. Proof & Approval"],
            ["agreement", "2. Contract Terms"],
            ["ledger", `3. Payment History (${contract.ledgerTransactions.length})`],
            ["dispute", `4. Dispute (${contract.disputes.length})`],
            ["audit", `5. Activity Log (${contract.auditEvents.length})`],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === key
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Proof & Approval */}
      {tab === "checklist" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-100/70 px-4 py-3 text-xs text-slate-600">
            <strong className="text-slate-800">How Proof &amp; Approval works:</strong>{" "}
            Money only moves after both sides agree. The driver completes each
            required proof step below, then the vendor reviews and approves each
            item to release payment.
          </div>

          {contract.escrowStatus === "UNFUNDED" && viewerRole === "DRIVER" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
              Wait to start this trip until the vendor deposits the fare. You
              will see a green <strong>Safely Held</strong> badge above once
              your pay is locked in.
            </div>
          )}

          {contract.evidentiaryItems.map((item, index) => {
            const latestSub = item.evidenceSubmissions[0] ?? null;
            const flags: string[] = latestSub
              ? JSON.parse(latestSub.integrityFlagsJson || "[]")
              : [];
            const meta: Record<string, unknown> = latestSub
              ? JSON.parse(latestSub.metadataJson || "{}")
              : {};
            const canDriverUpload =
              viewerRole === "DRIVER" &&
              (contract.status === "ACTIVE_FUNDED" ||
                (contract.status === "REVISION_REQUESTED" &&
                  latestSub?.reviewStatus === "REVISION_REQUESTED"));
            const canVendorReview =
              viewerRole === "VENDOR" &&
              contract.status === "EVIDENCE_SUBMITTED" &&
              Boolean(latestSub);

            return (
              <div
                key={item.id}
                className={`rounded-xl border bg-white p-5 shadow-sm ${
                  latestSub?.reviewStatus === "APPROVED"
                    ? "border-emerald-300"
                    : latestSub?.reviewStatus === "REVISION_REQUESTED"
                      ? "border-amber-400"
                      : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-400">
                        Step {index + 1} · {formatStage(item.stage)}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {formatRequirementType(item.requirementType)}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">
                      {item.label}
                    </h3>
                    <p className="text-xs text-slate-600">{item.instructions}</p>
                  </div>

                  {latestSub ? (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(latestSub.reviewStatus)}`}
                    >
                      {latestSub.submissionRound > 1
                        ? `Updated · ${formatReviewStatus(latestSub.reviewStatus)}`
                        : formatReviewStatus(latestSub.reviewStatus)}
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                      Not Submitted Yet
                    </span>
                  )}
                </div>

                {/* Submitted Proof Summary */}
                {latestSub && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                    {latestSub.latitude !== null && (
                      <div>
                        ✓ Checked in at{" "}
                        <span className="font-mono">
                          {latestSub.latitude.toFixed(4)},{" "}
                          {latestSub.longitude?.toFixed(4)}
                        </span>{" "}
                        {meta.advisoryLabel
                          ? `· ${String(meta.advisoryLabel)}`
                          : "· Location confirmed"}
                      </div>
                    )}
                    {latestSub.pinVerified && (
                      <div className="font-semibold text-emerald-700">
                        ✓ Passenger pickup code verified
                      </div>
                    )}
                    {latestSub.pinVerified === false && (
                      <div className="font-semibold text-emerald-700">
                        ✓ Passenger signature collected on screen
                      </div>
                    )}
                    {latestSub.fileOriginalName && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          ✓ Uploaded file:{" "}
                          <strong>{latestSub.fileOriginalName}</strong>
                        </div>
                        {latestSub.fileStorageKey && (
                          <a
                            href={`/api/v1/evidence/${latestSub.id}/download`}
                            className="font-semibold text-indigo-700 hover:underline"
                          >
                            View / Download File
                          </a>
                        )}
                      </div>
                    )}
                    {latestSub.attestationAccepted && (
                      <div className="text-emerald-800">
                        ✓ Driver confirmed: &ldquo;{latestSub.attestationText}&rdquo;
                      </div>
                    )}
                    {flags.length > 0 && (
                      <div className="mt-2 rounded bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700">
                        {flags.map(formatIntegrityFlag).join(" · ")}
                      </div>
                    )}
                    {latestSub.reviewNote && (
                      <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                        <strong>
                          Vendor Note ({formatReasonCode(latestSub.reviewReasonCode)}):
                        </strong>{" "}
                        {latestSub.reviewNote}
                      </div>
                    )}
                  </div>
                )}

                {/* Driver Upload Controls */}
                {canDriverUpload && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {item.requirementType === "GPS_TIMESTAMP" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleDemoGpsCapture(item.id, item.stage)
                        }
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Check In Here (Demo Location)
                      </button>
                    )}

                    {item.requirementType === "SIGNATURE_PIN" && (
                      <div className="w-full space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            maxLength={6}
                            placeholder={
                              revealedPin
                                ? `Enter code (e.g. ${revealedPin})`
                                : "6-digit pickup code"
                            }
                            value={pinInputs[item.id] ?? ""}
                            onChange={(e) =>
                              setPinInputs((p) => ({
                                ...p,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="w-44 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePinVerify(item.id)}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            Confirm Code
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSignatureModeItemId(
                                signatureModeItemId === item.id ? null : item.id
                              )
                            }
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {signatureModeItemId === item.id
                              ? "Hide Signature Box"
                              : "Or Have Passenger Sign"}
                          </button>
                        </div>
                        {signatureModeItemId === item.id && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                            <div className="mb-1.5 text-xs font-medium text-slate-600">
                              Ask the passenger to sign inside the box below:
                            </div>
                            <canvas
                              ref={canvasRef}
                              width={340}
                              height={90}
                              onMouseDown={(e) => {
                                isDrawingRef.current = true;
                                const ctx = canvasRef.current?.getContext("2d");
                                if (!ctx || !canvasRef.current) return;
                                const rect =
                                  canvasRef.current.getBoundingClientRect();
                                ctx.lineWidth = 2;
                                ctx.strokeStyle = "#0f172a";
                                ctx.beginPath();
                                ctx.moveTo(
                                  e.clientX - rect.left,
                                  e.clientY - rect.top
                                );
                              }}
                              onMouseMove={(e) => {
                                if (!isDrawingRef.current) return;
                                const ctx = canvasRef.current?.getContext("2d");
                                if (!ctx || !canvasRef.current) return;
                                const rect =
                                  canvasRef.current.getBoundingClientRect();
                                ctx.lineTo(
                                  e.clientX - rect.left,
                                  e.clientY - rect.top
                                );
                                ctx.stroke();
                              }}
                              onMouseUp={() => {
                                isDrawingRef.current = false;
                              }}
                              onMouseLeave={() => {
                                isDrawingRef.current = false;
                              }}
                              className="cursor-crosshair rounded border border-slate-300 bg-white"
                            />
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSignatureSubmit(item.id)}
                                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                              >
                                Save Signature
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const ctx = canvasRef.current?.getContext("2d");
                                  if (ctx && canvasRef.current) {
                                    ctx.clearRect(
                                      0,
                                      0,
                                      canvasRef.current.width,
                                      canvasRef.current.height
                                    );
                                  }
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                              >
                                Clear
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {(item.requirementType === "PHOTO" ||
                      item.requirementType === "RECEIPT_DOCUMENT") && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                          Choose Photo or PDF
                          <input
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleFileUpload(item.id, file);
                            }}
                          />
                        </label>
                        {demoMode && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleGenerateDemoReceiptPhoto(item.id)
                            }
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            Use Sample Receipt Photo
                          </button>
                        )}
                      </div>
                    )}

                    {item.requirementType === "ATTESTATION" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAttestationCheck(item.id)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        ✓ Confirm Trip Completed
                      </button>
                    )}
                  </div>
                )}

                {/* Vendor Review Controls */}
                {canVendorReview && latestSub && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApproveItem(latestSub.id)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        ✓ Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFlaggingItemId(
                            flaggingItemId === latestSub.id ? null : latestSub.id
                          )
                        }
                        className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        Ask for Update
                      </button>
                    </div>
                    {flaggingItemId === latestSub.id && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={flagNotes[latestSub.id] ?? ""}
                          onChange={(e) =>
                            setFlagNotes((p) => ({
                              ...p,
                              [latestSub.id]: e.target.value,
                            }))
                          }
                          placeholder="Tell the driver what needs to be fixed..."
                          className="flex-1 rounded-lg border border-amber-300 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleFlagItem(latestSub.id)}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Save Note
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Bottom Bar: Driver Submit */}
          {viewerRole === "DRIVER" &&
            ["ACTIVE_FUNDED", "REVISION_REQUESTED"].includes(contract.status) && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-300 bg-slate-900 p-5 text-white">
                <div>
                  <div className="text-sm font-bold">
                    Ready to Submit Your Proof?
                  </div>
                  <p className="text-xs text-slate-300">
                    Once every required step above is complete, send it to the
                    vendor for approval. If they don&apos;t respond within 48
                    hours, you get paid automatically.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSubmitBundle()}
                  className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  Submit All Proof for Approval
                </button>
              </div>
            )}

          {/* Bottom Bar: Vendor Approve & Pay */}
          {viewerRole === "VENDOR" &&
            contract.status === "EVIDENCE_SUBMITTED" && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-300 bg-slate-900 p-5 text-white">
                <div>
                  <div className="text-sm font-bold">
                    Approve Proof &amp; Pay Driver
                  </div>
                  <p className="text-xs text-slate-300">
                    {allApproved
                      ? "Every required item is approved—ready to release payment to the driver."
                      : anyFlagged
                        ? "You flagged an item above. Send the update request to the driver."
                        : "Approve each required item above to unlock payment release."}
                  </p>
                </div>
                <div className="flex gap-2">
                  {anyFlagged && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRequestRevision()}
                      className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300"
                    >
                      Ask Driver for Updates (Try{" "}
                      {contract.currentSubmissionRound} of{" "}
                      {contract.maxRevisionRounds})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || !allApproved}
                    onClick={() => void handleFinalRelease()}
                    className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Approve &amp; Pay {formatCents(contract.amountCents)}
                  </button>
                </div>
              </div>
            )}
        </div>
      )}

      {/* TAB 2: Contract Terms */}
      {tab === "agreement" && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Locked Trip Agreement
              </h2>
              <p className="text-xs text-slate-500">
                Saved at the time this trip was sent—neither side can alter
                these terms after signing.
              </p>
            </div>
            {contract.snapshot && (
              <span className="rounded bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-slate-600">
                Verification ID: {contract.snapshot.sha256Hash.slice(0, 12)}…
              </span>
            )}
          </div>
          <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
            {contract.snapshot?.renderedBodyMarkdown ?? "No terms saved yet."}
          </pre>
        </div>
      )}

      {/* TAB 3: Payment History */}
      {tab === "ledger" && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">
              Payment History for This Trip
            </h2>
          </div>
          {contract.ledgerTransactions.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No payments yet—the vendor hasn&apos;t deposited the trip fare yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {contract.ledgerTransactions.map((tx) => (
                <div key={tx.id} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {formatLedgerTxType(tx.transactionType)}
                    </span>
                    <span className="text-xs text-slate-500">
                      {new Date(tx.postedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    {tx.entries.map((e, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded bg-slate-50 px-3 py-1.5 text-xs"
                      >
                        <span className="text-slate-700">
                          <strong
                            className={
                              e.direction === "DEBIT"
                                ? "text-slate-900"
                                : "text-emerald-700"
                            }
                          >
                            {e.direction === "DEBIT" ? "From" : "To"}
                          </strong>{" "}
                          {formatAccountCode(e.accountCode)}
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          {formatCents(e.amountCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Dispute */}
      {tab === "dispute" && (
        <div className="space-y-4">
          {!activeDispute ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
              No problems have been reported on this trip.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">
                  Dispute — {formatReasonCode(activeDispute.reasonCode)}
                </h2>
                <span
                  className={`rounded-full px-3 py-0.5 text-xs font-semibold ${statusBadgeClass(
                    activeDispute.status === "RESOLVED"
                      ? "COMPLETED_RELEASED"
                      : "DISPUTED"
                  )}`}
                >
                  {activeDispute.status === "RESOLVED"
                    ? "Resolved"
                    : "Under Review"}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {activeDispute.description}
              </p>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="font-bold uppercase text-slate-500">
                    Vendor&apos;s Side ({contract.vendorOrg.name})
                  </div>
                  <p className="mt-1.5 text-slate-800">
                    {activeDispute.vendorStatement ?? "No note submitted."}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="font-bold uppercase text-slate-500">
                    Driver&apos;s Side ({contract.contractorUser.fullName})
                  </div>
                  <p className="mt-1.5 text-slate-800">
                    {activeDispute.contractorStatement ?? "No note submitted."}
                  </p>
                </div>
              </div>

              {activeDispute.status === "RESOLVED" && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
                  <div className="font-bold">
                    Mediator Decision:{" "}
                    {formatResolutionType(activeDispute.resolutionType)}
                  </div>
                  <p className="mt-1 text-xs">{activeDispute.resolutionSummary}</p>
                  <div className="mt-2 font-mono text-xs font-bold">
                    Paid to Driver:{" "}
                    {formatCents(activeDispute.contractorAwardGrossCents ?? 0)}{" "}
                    · Refunded to Vendor:{" "}
                    {formatCents(activeDispute.vendorRefundCents ?? 0)}
                  </div>
                </div>
              )}

              {/* Mediator Decision Panel */}
              {viewerRole === "ARBITER" &&
                activeDispute.status !== "RESOLVED" && (
                  <div className="mt-6 rounded-xl border border-slate-300 bg-slate-50 p-5">
                    <h3 className="text-base font-bold text-slate-900">
                      Mediator Decision
                    </h3>
                    <div className="mt-3 flex flex-wrap gap-3 text-sm">
                      {(
                        [
                          ["FULL_RELEASE", "Pay Driver 100%"],
                          ["SPLIT", "Split the Fare"],
                          ["FULL_REFUND", "Refund Vendor 100%"],
                        ] as const
                      ).map(([val, label]) => (
                        <label
                          key={val}
                          className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                        >
                          <input
                            type="radio"
                            checked={resolutionType === val}
                            onChange={() => setResolutionType(val)}
                          />
                          {label}
                        </label>
                      ))}
                    </div>

                    {resolutionType === "SPLIT" && (
                      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700">
                            Amount Paid to Driver (USD)
                          </label>
                          <input
                            type="text"
                            value={splitDriverDollars}
                            onChange={(e) =>
                              setSplitDriverDollars(e.target.value)
                            }
                            className="mt-1 w-32 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                          />
                        </div>
                        <div className="pt-4 font-mono text-slate-700">
                          Refunded to Vendor:{" "}
                          <strong>
                            {formatCents(
                              Math.max(
                                0,
                                contract.amountCents -
                                  Math.round(
                                    parseFloat(splitDriverDollars || "0") * 100
                                  )
                              )
                            )}
                          </strong>{" "}
                          (Total: {formatCents(contract.amountCents)})
                        </div>
                      </div>
                    )}

                    <textarea
                      rows={3}
                      value={rulingSummary}
                      onChange={(e) => setRulingSummary(e.target.value)}
                      className="mt-3 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleArbiterResolve(activeDispute.id)}
                      className="mt-3 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Confirm Decision &amp; Settle Funds
                    </button>
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Activity Log */}
      {tab === "audit" && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Verified Activity Log
              </h2>
              <p className="text-xs text-slate-600">
                Every signature, deposit, uploaded proof, and payout is
                permanently recorded so neither side can tamper with the history.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleVerifyAuditChain()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Verify Records
            </button>
          </div>

          {auditVerify && (
            <div
              className={`mt-4 rounded-lg px-4 py-3 text-xs font-semibold ${
                auditVerify.valid
                  ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                  : "bg-rose-50 text-rose-800 ring-1 ring-rose-200"
              }`}
            >
              {auditVerify.valid
                ? `✓ All ${auditVerify.checkedEvents} activity entries and ${auditVerify.checkedFiles} uploaded file(s) are intact and verified.`
                : `✗ Record verification issue: ${auditVerify.reason}`}
            </div>
          )}

          <div className="mt-4 divide-y divide-slate-200">
            {contract.auditEvents.map((ev) => (
              <div key={ev.id} className="py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-slate-400">
                      #{ev.seq}
                    </span>{" "}
                    <span className="font-semibold text-slate-900">
                      {formatAuditAction(ev.action)}
                    </span>
                  </div>
                  <span className="text-slate-500">
                    {ev.actorName ?? "Automatic System"} ·{" "}
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
