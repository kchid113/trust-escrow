"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  formatCents,
  formatCountdown,
  formatStatusLabel,
  statusBadgeClass,
} from "./format";

interface DriverContractSummary {
  id: string;
  contractNumber: string;
  title: string;
  vendorName: string;
  status: string;
  escrowStatus: string;
  amountCents: number;
  reviewDeadlineAt: string | null;
}

interface DriverDashboardProps {
  driverName: string;
  vehicleInfo: string | null;
  availablePayableCents: number;
  demoBankBalanceCents: number;
  guaranteedEscrowCents: number;
  connectedVendors: Array<{ id: string; name: string; inviteCode: string }>;
  contracts: DriverContractSummary[];
}

export function DriverDashboardClient(props: DriverDashboardProps) {
  const router = useRouter();
  const [payable, setPayable] = useState(props.availablePayableCents);
  const [bankBalance, setBankBalance] = useState(props.demoBankBalanceCents);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawMsg, setWithdrawMsg] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState("");
  const [connectMsg, setConnectMsg] = useState<string | null>(null);

  async function withdrawAll() {
    setWithdrawing(true);
    setWithdrawMsg(null);
    try {
      const res = await fetch("/api/v1/wallet/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setWithdrawMsg(data.error?.message ?? "Withdrawal failed");
      } else {
        setPayable(data.availablePayableCents);
        setBankBalance(data.demoBankBalanceCents);
        setWithdrawMsg(
          `Withdrew ${formatCents(data.withdrawnCents)} to your demo bank (${data.railReferenceId})`
        );
        router.refresh();
      }
    } finally {
      setWithdrawing(false);
    }
  }

  async function connectToVendor(e: React.FormEvent) {
    e.preventDefault();
    setConnectMsg(null);
    const res = await fetch("/api/v1/invites/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inviteCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setConnectMsg(data.error?.message ?? "Invalid invite code");
    } else {
      setConnectMsg(`Connected to ${data.connection.vendorOrg.name}!`);
      setInviteCode("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {props.driverName} — Contractor Portal
        </h1>
        <p className="text-sm text-slate-600">
          {props.vehicleInfo ?? "Independent Contractor"} · Connected to{" "}
          {props.connectedVendors.map((v) => v.name).join(", ") || "no vendors yet"}
        </p>
      </div>

      {/* Driver Financial KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Available Payout Balance (Payable)
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {formatCents(payable)}
          </div>
          <div className="mt-3">
            <button
              type="button"
              disabled={withdrawing || payable <= 0}
              onClick={() => void withdrawAll()}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {withdrawing ? "Disbursing..." : "Withdraw to Local Bank"}
            </button>
          </div>
          {withdrawMsg && (
            <p className="mt-2 text-xs text-emerald-700">{withdrawMsg}</p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Local Demo Bank Account
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatCents(bankBalance)}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Simulated external bank receiving settled disbursements
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Guaranteed in Escrow
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-indigo-700">
            {formatCents(props.guaranteedEscrowCents)}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Locked by vendor before trip dispatch
          </p>
        </div>
      </div>

      {/* Trip Cards */}
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">My Escrowed Trips</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {props.contracts.map((c) => {
            const sla = formatCountdown(c.reviewDeadlineAt);
            return (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-slate-500">
                        {c.contractNumber} · {c.vendorName}
                      </span>
                      <h3 className="text-base font-bold text-slate-900">
                        {c.title}
                      </h3>
                    </div>
                    <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
                      {formatCents(c.amountCents)}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(c.status)}`}
                    >
                      {formatStatusLabel(c.status)}
                    </span>
                    {c.escrowStatus === "FUNDED" && (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                        ESCROW LOCKED
                      </span>
                    )}
                    {sla && (
                      <span className="font-mono text-xs text-amber-700">
                        SLA: {sla}
                      </span>
                    )}
                  </div>
                </div>

                <Link
                  href={`/contracts/${c.id}`}
                  className="mt-4 inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {c.status === "PENDING_CONTRACTOR_SIGNATURE"
                    ? "Review & Sign Contract →"
                    : c.status === "ACTIVE_FUNDED"
                      ? "Upload Proof & Attest →"
                      : c.status === "REVISION_REQUESTED"
                        ? "Fix Flagged Evidence →"
                        : "Open Contract Room →"}
                </Link>
              </div>
            );
          })}
        </div>
      </div>

      {/* Connect to Vendor by Invite Code */}
      <form
        onSubmit={connectToVendor}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h3 className="text-sm font-bold text-slate-900">
          Connect to a Vendor via Invite Code
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="e.g. METRO-VIP-2026"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            required
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-slate-900"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Connect Vendor
          </button>
        </div>
        {connectMsg && (
          <p className="mt-2 text-xs font-medium text-emerald-700">
            {connectMsg}
          </p>
        )}
      </form>
    </div>
  );
}
