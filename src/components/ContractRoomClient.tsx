"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import {
  formatCents,
  formatCountdown,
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

  // Arbiter ruling state
  const [resolutionType, setResolutionType] = useState<
    "FULL_RELEASE" | "SPLIT" | "FULL_REFUND"
  >("SPLIT");
  const [splitDriverDollars, setSplitDriverDollars] = useState(
    ((contract.amountCents * 0.85) / 100).toFixed(2)
  );
  const [rulingSummary, setRulingSummary] = useState(
    "Reviewed frozen contract tardiness clause alongside FBO security hold documentation. Issuing balanced partial settlement."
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
          text: data.error?.message ?? "Action failed",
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
      "Contract digitally signed against immutable SHA-256 snapshot! Waiting for vendor to fund escrow."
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
      `Escrow funded (${formatCents(contract.amountCents)}) from simulated bank into ESCROW_HOLDING vault!`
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
      "GPS coordinates & UTC timestamp captured and verified within geofence!"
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
      "Passenger Boarding PIN cryptographically verified!"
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
      "Passenger signature captured & cryptographically hashed!"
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
              ? "Vendor late cancellation (25% kill fee released to driver, 75% refunded)"
              : mode === "MUTUAL_REFUND"
                ? "Mutual pre-trip cancellation (100% refunded to vendor)"
                : "Cancelled prior to escrow funding",
        }),
      },
      mode === "LATE_CANCEL_SPLIT"
        ? "Late cancellation settled: 25% kill fee credited to driver, 75% refunded to vendor bank!"
        : mode === "MUTUAL_REFUND"
          ? "Contract cancelled: 100% of escrowed funds refunded to vendor bank!"
          : "Contract cancelled prior to funding."
    );
  }

  async function handleFileUpload(itemId: string, file: File) {
    const fd = new FormData();
    fd.append("evidentiaryItemId", itemId);
    fd.append("file", file);
    fd.append("caption", "Uploaded via TrustEscrow Driver Portal");
    await apiCall(
      `/api/v1/contracts/${contract.id}/evidence`,
      { method: "POST", body: fd },
      `Uploaded ${file.name} (magic bytes verified & SHA-256 hashed)!`
    );
  }

  async function handleGenerateDemoReceiptPhoto(itemId: string) {
    // Creates a valid minimal JPEG header + unique nonce bytes so reviewers can test real upload & SHA-256 hashing in 1 click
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
            "I certify the trip was completed safely per contract and all uploaded evidence is genuine.",
        }),
      },
      "Post-trip attestation recorded!"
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
            "I attest that I fulfilled the contracted service and all submitted evidence is authentic.",
        }),
      },
      "Evidence bundle submitted & Party 1 attestation recorded! Vendor review SLA countdown started."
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
      "Evidence item approved."
    );
  }

  async function handleFlagItem(submissionId: string) {
    const note =
      flagNotes[submissionId]?.trim() ||
      "Receipt image is unreadable; please upload a clearer photo.";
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
      "Item flagged. Click 'Send Revision Request' to notify the driver."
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
          reasonSummary: "Please re-upload flagged evidentiary item(s).",
        }),
      },
      "Revision requested! SLA timer paused until driver resubmits."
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
      `Dual-party acceptance complete! ${formatCents(contract.amountCents)} released from escrow to ${contract.contractorUser.fullName}'s Payable Wallet.`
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
      "Simulated +48h SLA expiry! Anti-hostage auto-release transferred escrow to Driver Payable."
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
            "Escalating to Platform Arbiter for neutral review of evidence and contract clauses.",
        }),
      },
      "Formal dispute opened. Escrow and SLA timer are frozen for Platform Arbiter review."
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
      "Binding arbiter ruling executed! Double-entry escrow settlement posted atomically."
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

  const slaText = formatCountdown(contract.reviewDeadlineAt);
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

  return (
    <div className="space-y-6">
      {/* Sticky Contract Header */}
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
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-800">
                  {formatCents(contract.amountCents)} LOCKED IN ESCROW
                </span>
              )}
              {slaText && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-900">
                  Review SLA: {slaText}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              {contract.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Vendor: <strong>{contract.vendorOrg.name}</strong> · Contractor:{" "}
              <strong>{contract.contractorUser.fullName}</strong> · Fare:{" "}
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
                Download Settlement Receipt (JSON)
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
                  Mutual Cancel (100% Refund)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelContract("LATE_CANCEL_SPLIT")}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Late Cancel (25% Kill Fee)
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
                  Cancel Contract
                </button>
              )}
            {demoMode && contract.status === "EVIDENCE_SUBMITTED" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSimulateSlaExpiry()}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Demo: Simulate SLA Expiry (+48h)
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
                  Escalate Dispute
                </button>
              )}
          </div>
        </div>

        {/* Inline Status / Feedback Banner */}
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

        {/* Boarding PIN Banner for Demo Ergonomics */}
        {revealedPin && contract.status === "ACTIVE_FUNDED" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
            <div>
              <strong>Passenger Boarding PIN (Share with VIP Passenger):</strong>{" "}
              <span className="ml-1 rounded bg-white px-2 py-0.5 font-mono text-sm font-bold tracking-widest text-indigo-950 ring-1 ring-indigo-300">
                {revealedPin}
              </span>
            </div>
            <span className="text-indigo-700">
              Stored salted-hashed in DB; driver enters this on Pickup Confirmation.
            </span>
          </div>
        )}

        {/* Primary Contextual Action Banner: Driver Sign */}
        {viewerRole === "DRIVER" &&
          contract.status === "PENDING_CONTRACTOR_SIGNATURE" && (
            <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
              <div className="text-sm font-bold text-indigo-950">
                Action Required: Review Frozen Terms &amp; Digitally Sign
              </div>
              <p className="mt-1 text-xs text-indigo-800">
                Inspect the Agreement &amp; Evidentiary Checklist below. Your
                signature binds to SHA-256 hash{" "}
                <code className="font-mono">
                  {contract.snapshot?.sha256Hash.slice(0, 16)}...
                </code>
                .
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Full Legal Name"
                  className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDriverSign()}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  Accept &amp; Sign Contract
                </button>
              </div>
            </div>
          )}

        {/* Primary Contextual Action Banner: Vendor Fund Escrow */}
        {viewerRole === "VENDOR" && contract.status === "AWAITING_FUNDING" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div>
              <div className="text-sm font-bold text-emerald-950">
                Driver Signed — Ready to Fund Escrow (
                {formatCents(contract.amountCents)})
              </div>
              <p className="mt-0.5 text-xs text-emerald-800">
                Simulated Bank Balance:{" "}
                <strong className="font-mono">
                  {formatCents(contract.vendorOrg.demoBankBalanceCents)}
                </strong>{" "}
                · Funding locks cash in{" "}
                <code className="font-mono">ESCROW_HOLDING</code> and issues a
                6-digit Passenger Boarding PIN.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleVendorFund()}
              className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Fund Escrow ({formatCents(contract.amountCents)})
            </button>
          </div>
        )}

        {/* Optional Dispute Escalation Form */}
        {showDisputeForm && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
            <div className="text-sm font-bold text-rose-900">
              Open Formal Dispute (Freezes Escrow &amp; SLA Timer)
            </div>
            <textarea
              rows={3}
              value={disputeDesc}
              onChange={(e) => setDisputeDesc(e.target.value)}
              placeholder="Explain the dispute clearly for the Platform Arbiter (min 15 chars)..."
              className="mt-2 w-full rounded-lg border border-rose-300 bg-white p-2.5 text-sm"
            />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOpenDispute()}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
              >
                Submit Dispute to Arbiter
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
            ["checklist", "1. Evidentiary Checklist & Review"],
            ["agreement", "2. Frozen Agreement"],
            ["ledger", `3. Double-Entry Ledger (${contract.ledgerTransactions.length})`],
            ["dispute", `4. Dispute & Arbiter (${contract.disputes.length})`],
            ["audit", `5. Hash-Chained Audit (${contract.auditEvents.length})`],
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

      {/* TAB 1: Evidentiary Checklist & Dual-Party Acceptance */}
      {tab === "checklist" && (
        <div className="space-y-4">
          {contract.escrowStatus === "UNFUNDED" && viewerRole === "DRIVER" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
              Evidence uploads stay locked until the vendor funds escrow. Do not
              dispatch before seeing the green{" "}
              <strong>LOCKED IN ESCROW</strong> guarantee.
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
                      <span className="font-mono text-xs font-bold text-slate-400">
                        #{index + 1} · {item.stage}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {item.requirementType}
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
                      v{latestSub.submissionRound} · {latestSub.reviewStatus}
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                      Pending Proof
                    </span>
                  )}
                </div>

                {/* Existing Submission Display */}
                {latestSub && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                    {latestSub.latitude !== null && (
                      <div className="font-mono">
                        GPS: {latestSub.latitude.toFixed(4)},{" "}
                        {latestSub.longitude?.toFixed(4)} ·{" "}
                        {String(meta.advisoryLabel ?? "Coordinates verified")}
                      </div>
                    )}
                    {latestSub.pinVerified && (
                      <div className="font-semibold text-emerald-700">
                        ✓ Cryptographic 6-Digit Passenger Boarding PIN Verified
                      </div>
                    )}
                    {latestSub.fileOriginalName && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          File: <strong>{latestSub.fileOriginalName}</strong>{" "}
                          {latestSub.fileSha256 && (
                            <span className="font-mono text-[11px] text-slate-500">
                              SHA-256: {latestSub.fileSha256.slice(0, 16)}...
                            </span>
                          )}
                        </div>
                        {latestSub.fileStorageKey && (
                          <a
                            href={`/api/v1/evidence/${latestSub.id}/download`}
                            className="font-semibold text-indigo-700 hover:underline"
                          >
                            Download Proof
                          </a>
                        )}
                      </div>
                    )}
                    {latestSub.attestationAccepted && (
                      <div className="text-emerald-800">
                        ✓ Attested: &ldquo;{latestSub.attestationText}&rdquo;
                      </div>
                    )}
                    {flags.length > 0 && (
                      <div className="mt-2 rounded bg-rose-50 px-2.5 py-1 font-mono text-[11px] font-bold text-rose-700">
                        Integrity Flag(s): {flags.join(", ")}
                      </div>
                    )}
                    {latestSub.reviewNote && (
                      <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                        <strong>
                          Vendor Flag ({latestSub.reviewReasonCode}):
                        </strong>{" "}
                        {latestSub.reviewNote}
                      </div>
                    )}
                  </div>
                )}

                {/* Driver Interactive Capture Controls */}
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
                        Capture GPS Check-In (Demo Coords)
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
                                ? `PIN e.g. ${revealedPin}`
                                : "6-digit PIN"
                            }
                            value={pinInputs[item.id] ?? ""}
                            onChange={(e) =>
                              setPinInputs((p) => ({
                                ...p,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="w-36 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePinVerify(item.id)}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            Verify Boarding PIN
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
                              ? "Hide Signature Pad"
                              : "Use Passenger Signature Fallback"}
                          </button>
                        </div>
                        {signatureModeItemId === item.id && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                            <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                              Passenger On-Screen Signature Canvas (draw below)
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
                                Save Passenger Signature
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
                          Upload File (JPG/PNG/PDF)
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
                            1-Click Demo Receipt JPEG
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
                        ✓ Confirm &amp; Sign Post-Trip Attestation
                      </button>
                    )}
                  </div>
                )}

                {/* Vendor Item-by-Item Adjudication Controls */}
                {canVendorReview && latestSub && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApproveItem(latestSub.id)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        ✓ Approve Item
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
                        Flag for Revision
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
                          placeholder="Reason for flagging (min 10 chars)..."
                          className="flex-1 rounded-lg border border-amber-300 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleFlagItem(latestSub.id)}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Save Flag
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Bottom Bar: Driver Submit & Attest (Party 1) */}
          {viewerRole === "DRIVER" &&
            ["ACTIVE_FUNDED", "REVISION_REQUESTED"].includes(contract.status) && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-300 bg-slate-900 p-5 text-white">
                <div>
                  <div className="text-sm font-bold">
                    Party 1 Completion Attestation
                  </div>
                  <p className="text-xs text-slate-300">
                    Once all required proofs are uploaded, submit your attested
                    package to start the vendor&apos;s 48-hour review SLA.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSubmitBundle()}
                  className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  Submit Evidence &amp; Attest Completion
                </button>
              </div>
            )}

          {/* Bottom Bar: Vendor Dual-Party Release OR Revision Request (Party 2) */}
          {viewerRole === "VENDOR" &&
            contract.status === "EVIDENCE_SUBMITTED" && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-300 bg-slate-900 p-5 text-white">
                <div>
                  <div className="text-sm font-bold">
                    Party 2 Final Acceptance &amp; Escrow Release
                  </div>
                  <p className="text-xs text-slate-300">
                    {allApproved
                      ? "All required items approved! Ready to release funds atomically."
                      : anyFlagged
                        ? "Flagged items detected. Send a revision request to the driver."
                        : "Approve every required item above to unlock escrow release."}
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
                      Send Revision Request (Round{" "}
                      {contract.currentSubmissionRound}/
                      {contract.maxRevisionRounds})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || !allApproved}
                    onClick={() => void handleFinalRelease()}
                    className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Accept Fulfillment &amp; Release{" "}
                    {formatCents(contract.amountCents)}
                  </button>
                </div>
              </div>
            )}
        </div>
      )}

      {/* TAB 2: Frozen Contract Agreement */}
      {tab === "agreement" && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <h2 className="text-lg font-bold text-slate-900">
              Immutable Frozen Contract Snapshot
            </h2>
            {contract.snapshot && (
              <span className="rounded bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-700">
                SHA-256: {contract.snapshot.sha256Hash}
              </span>
            )}
          </div>
          <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
            {contract.snapshot?.renderedBodyMarkdown ?? "No snapshot frozen yet."}
          </pre>
        </div>
      )}

      {/* TAB 3: Double-Entry Escrow Ledger */}
      {tab === "ledger" && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">
              Contract Double-Entry Journal Entries
            </h2>
          </div>
          {contract.ledgerTransactions.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No ledger postings yet—escrow has not been funded.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {contract.ledgerTransactions.map((tx) => (
                <div key={tx.id} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {tx.transactionType} — {tx.description}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      {new Date(tx.postedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    {tx.entries.map((e, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded bg-slate-50 px-3 py-1.5 font-mono text-xs"
                      >
                        <span>
                          <strong
                            className={
                              e.direction === "DEBIT"
                                ? "text-slate-900"
                                : "text-emerald-700"
                            }
                          >
                            {e.direction}
                          </strong>{" "}
                          {e.accountCode}
                        </span>
                        <span className="font-bold">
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

      {/* TAB 4: Dispute & Arbiter Resolution */}
      {tab === "dispute" && (
        <div className="space-y-4">
          {!activeDispute ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
              No disputes have been opened on this contract.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">
                  Dispute — {activeDispute.reasonCode}
                </h2>
                <span
                  className={`rounded-full px-3 py-0.5 text-xs font-semibold ${statusBadgeClass(
                    activeDispute.status === "RESOLVED"
                      ? "COMPLETED_RELEASED"
                      : "DISPUTED"
                  )}`}
                >
                  {activeDispute.status}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {activeDispute.description}
              </p>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="font-bold uppercase text-slate-500">
                    Vendor Statement ({contract.vendorOrg.name})
                  </div>
                  <p className="mt-1.5 text-slate-800">
                    {activeDispute.vendorStatement ?? "No statement submitted."}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="font-bold uppercase text-slate-500">
                    Contractor Statement ({contract.contractorUser.fullName})
                  </div>
                  <p className="mt-1.5 text-slate-800">
                    {activeDispute.contractorStatement ??
                      "No statement submitted."}
                  </p>
                </div>
              </div>

              {activeDispute.status === "RESOLVED" && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
                  <div className="font-bold">
                    Binding Arbiter Ruling: {activeDispute.resolutionType}
                  </div>
                  <p className="mt-1 text-xs">{activeDispute.resolutionSummary}</p>
                  <div className="mt-2 font-mono text-xs font-bold">
                    Contractor Award:{" "}
                    {formatCents(activeDispute.contractorAwardGrossCents ?? 0)}{" "}
                    · Vendor Refund:{" "}
                    {formatCents(activeDispute.vendorRefundCents ?? 0)}
                  </div>
                </div>
              )}

              {/* Interactive Arbiter Adjudication Panel */}
              {viewerRole === "ARBITER" &&
                activeDispute.status !== "RESOLVED" && (
                  <div className="mt-6 rounded-xl border border-slate-300 bg-slate-50 p-5">
                    <h3 className="text-base font-bold text-slate-900">
                      Platform Arbiter Binding Ruling Panel
                    </h3>
                    <div className="mt-3 flex flex-wrap gap-3 text-sm">
                      {(
                        [
                          ["FULL_RELEASE", "Release 100% to Driver"],
                          ["SPLIT", "Custom Split Settlement"],
                          ["FULL_REFUND", "Refund 100% to Vendor"],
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
                            Award to Driver (USD)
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
                          Refund to Vendor:{" "}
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
                      Execute Binding Ruling &amp; Settle Escrow
                    </button>
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Hash-Chained Audit Log */}
      {tab === "audit" && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tamper-Evident SHA-256 Hash-Chained Audit Log
              </h2>
              <p className="text-xs text-slate-600">
                Every lifecycle transition, signature, evidence upload, and
                escrow settlement links cryptographically to the prior event.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleVerifyAuditChain()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Verify Hash Chain &amp; Files
            </button>
          </div>

          {auditVerify && (
            <div
              className={`mt-4 rounded-lg px-4 py-3 font-mono text-xs font-semibold ${
                auditVerify.valid
                  ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                  : "bg-rose-50 text-rose-800 ring-1 ring-rose-200"
              }`}
            >
              {auditVerify.valid
                ? `✓ CRYPTOGRAPHICALLY VALID — ${auditVerify.checkedEvents} chained events and ${auditVerify.checkedFiles} stored files verified intact.`
                : `✗ TAMPER DETECTED — ${auditVerify.reason}`}
            </div>
          )}

          <div className="mt-4 divide-y divide-slate-200">
            {contract.auditEvents.map((ev) => (
              <div key={ev.id} className="py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-slate-500">
                      #{ev.seq}
                    </span>{" "}
                    <span className="font-bold text-slate-900">{ev.action}</span>
                    {ev.fromState && ev.toState && (
                      <span className="ml-2 font-mono text-[11px] text-slate-600">
                        {ev.fromState} → {ev.toState}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-slate-500">
                    {ev.actorName ?? ev.actorType} ·{" "}
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10px] text-slate-400">
                  hash: {ev.eventHash}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
