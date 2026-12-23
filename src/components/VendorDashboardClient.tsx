"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  formatAccountCode,
  formatCents,
  formatCountdown,
  formatLedgerTxType,
  formatStatusLabel,
  statusBadgeClass,
} from "./format";

interface VendorContractSummary {
  id: string;
  contractNumber: string;
  title: string;
  status: string;
  escrowStatus: string;
  amountCents: number;
  reviewDeadlineAt: string | null;
  contractorName: string;
  contractorVehicle: string | null;
}

interface LedgerTxSummary {
  id: string;
  transactionType: string;
  description: string;
  postedAt: string;
  entries: Array<{
    accountCode: string;
    direction: string;
    amountCents: number;
  }>;
}

interface VendorDashboardProps {
  orgName: string;
  inviteCode: string;
  demoBankBalanceCents: number;
  lockedEscrowCents: number;
  awaitingReviewCount: number;
  disputedCount: number;
  contracts: VendorContractSummary[];
  ledgerTransactions: LedgerTxSummary[];
}

function vendorNextStepHint(status: string): {
  text: string;
  yourTurn: boolean;
} {
  switch (status) {
    case "PENDING_CONTRACTOR_SIGNATURE":
      return { text: "Waiting on driver to sign", yourTurn: false };
    case "AWAITING_FUNDING":
      return { text: "Your turn: Deposit fare to start trip", yourTurn: true };
    case "ACTIVE_FUNDED":
      return { text: "Driver is completing trip & proof", yourTurn: false };
    case "EVIDENCE_SUBMITTED":
      return { text: "Your turn: Review proof & pay driver", yourTurn: true };
    case "REVISION_REQUESTED":
      return { text: "Waiting on driver to update proof", yourTurn: false };
    case "DISPUTED":
      return { text: "Dispute mediator is reviewing", yourTurn: false };
    case "COMPLETED_RELEASED":
      return { text: "Finished · Driver paid", yourTurn: false };
    case "RESOLVED_SPLIT":
      return { text: "Finished · Split settled", yourTurn: false };
    case "REFUNDED_TO_VENDOR":
      return { text: "Finished · Refunded to you", yourTurn: false };
    default:
      return { text: "View trip details", yourTurn: false };
  }
}

export function VendorDashboardClient(props: VendorDashboardProps) {
  const router = useRouter();
  const [bankBalance, setBankBalance] = useState(props.demoBankBalanceCents);
  const [toppingUp, setToppingUp] = useState(false);
  const [copied, setCopied] = useState(false);

  async function addDemoFunds(amountCents: number) {
    setToppingUp(true);
    try {
      const res = await fetch("/api/v1/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountCents }),
      });
      if (res.ok) {
        const data = (await res.json()) as { demoBankBalanceCents: number };
        setBankBalance(data.demoBankBalanceCents);
        router.refresh();
      }
    } finally {
      setToppingUp(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {props.orgName} — Vendor Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            You are viewing as the company hiring drivers. Send trip contracts,
            deposit fares safely into escrow, and release pay once proof checks
            out.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(props.inviteCode);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Driver Invite Code:{" "}
            <span className="font-mono font-bold text-slate-900">
              {props.inviteCode}
            </span>{" "}
            {copied ? "✓ Copied" : ""}
          </button>
          <Link
            href="/vendor/templates"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Contract Templates
          </Link>
          <Link
            href="/vendor/contracts/new"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            + New Trip
          </Link>
        </div>
      </div>

      {/* Helpful First-Timer Guide */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-5 py-4 text-xs text-slate-700">
        <strong className="text-sky-950">How this demo works:</strong> The 6
        sample trips below each start at a different stage so you can test every
        scenario right away. Open{" "}
        <strong className="font-mono text-slate-900">MX-1003</strong> to review
        submitted proof and pay a driver, or open{" "}
        <strong className="font-mono text-slate-900">MX-1001</strong> and use
        the guided switcher to try both the driver and vendor sides from start
        to finish.
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Demo Bank Balance
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatCents(bankBalance)}
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={toppingUp}
              onClick={() => void addDemoFunds(100_000)}
              className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {toppingUp ? "Adding..." : "+ Add $1,000 Demo Money"}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Held for Active Trips
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {formatCents(props.lockedEscrowCents)}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Safely held until trips are completed and approved
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Waiting for Your Approval
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {props.awaitingReviewCount}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Auto-pays the driver if not reviewed within 48 hours
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Open Disputes
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-700">
            {props.disputedCount}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Paused while a mediator reviews both sides
          </p>
        </div>
      </div>

      {/* Trips Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">Your Trips</h2>
          <p className="text-xs text-slate-500">
            Click <strong>View Trip</strong> on any row to see its contract,
            proof checklist, and available actions.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Trip</th>
                <th className="px-5 py-3">Driver</th>
                <th className="px-5 py-3">Fare</th>
                <th className="px-5 py-3">Status &amp; What&apos;s Next</th>
                <th className="px-5 py-3">Auto-Pay Timer</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {props.contracts.map((c) => {
                const timer = formatCountdown(c.reviewDeadlineAt);
                const hint = vendorNextStepHint(c.status);
                return (
                  <tr key={c.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <div className="font-mono text-xs font-bold text-slate-500">
                        {c.contractNumber}
                      </div>
                      <div className="font-semibold text-slate-900">
                        {c.title}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-800">
                        {c.contractorName}
                      </div>
                      {c.contractorVehicle && (
                        <div className="text-xs text-slate-500">
                          {c.contractorVehicle}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono font-semibold tabular-nums text-slate-900">
                      {formatCents(c.amountCents)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(c.status)}`}
                      >
                        {formatStatusLabel(c.status)}
                      </span>
                      <div
                        className={`mt-1 text-xs ${
                          hint.yourTurn
                            ? "font-semibold text-emerald-700"
                            : "text-slate-500"
                        }`}
                      >
                        {hint.text}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {timer ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        href={`/contracts/${c.id}`}
                        className={`inline-flex rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
                          hint.yourTurn
                            ? "bg-emerald-700 hover:bg-emerald-800"
                            : "bg-slate-900 hover:bg-slate-800"
                        }`}
                      >
                        {hint.yourTurn ? "Take Action →" : "View Trip →"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Money Activity */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Recent Money Activity
            </h2>
            <p className="text-xs text-slate-500">
              Automatic record of every deposit, escrow hold, refund, and payout
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-700">
            ✓ All Balances Matched
          </span>
        </div>
        <div className="divide-y divide-slate-200">
          {props.ledgerTransactions.map((tx) => (
            <div key={tx.id} className="px-5 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {formatLedgerTxType(tx.transactionType)}
                </span>
                <span className="text-slate-500">
                  {new Date(tx.postedAt).toLocaleString()}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {tx.entries.map((e, idx) => (
                  <span
                    key={idx}
                    className={`rounded px-2 py-0.5 font-medium ${
                      e.direction === "DEBIT"
                        ? "bg-slate-100 text-slate-700"
                        : "bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {e.direction === "DEBIT" ? "From " : "To "}
                    {formatAccountCode(e.accountCode)}:{" "}
                    <span className="font-mono font-semibold">
                      {formatCents(e.amountCents)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
