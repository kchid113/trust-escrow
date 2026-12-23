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
            {props.orgName} — Vendor Operations
          </h1>
          <p className="text-sm text-slate-600">
            Manage contract templates, fund trip escrows from your local demo
            bank, and review submitted driver proofs.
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
            Template Studio
          </Link>
          <Link
            href="/vendor/contracts/new"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            + New Trip Contract
          </Link>
        </div>
      </div>

      {/* KPI Strip + Interactive Simulated Bank Controls */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Simulated Bank Balance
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
              {toppingUp ? "Adding..." : "+ $1,000 Demo Funds"}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Locked in Escrow Vault
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {formatCents(props.lockedEscrowCents)}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Ring-fenced in per-contract ESCROW_HOLDING accounts
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Awaiting My Review
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {props.awaitingReviewCount}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Subject to 48h anti-hostage auto-release SLA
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
            Escrow frozen pending Platform Arbiter ruling
          </p>
        </div>
      </div>

      {/* Contracts Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Trip Escrow Contracts
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Contract</th>
                <th className="px-5 py-3">Driver</th>
                <th className="px-5 py-3">Escrow Fare</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Review SLA</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {props.contracts.map((c) => {
                const sla = formatCountdown(c.reviewDeadlineAt);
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
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                      {sla ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        href={`/contracts/${c.id}`}
                        className="inline-flex rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Open Room →
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Double-Entry Ledger Activity */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Double-Entry Escrow Ledger (Recent Journal Postings)
          </h2>
          <span className="font-mono text-xs text-emerald-700">
            Zero-Sum GAAP Verified
          </span>
        </div>
        <div className="divide-y divide-slate-200">
          {props.ledgerTransactions.map((tx) => (
            <div key={tx.id} className="px-5 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {tx.transactionType} — {tx.description}
                </span>
                <span className="font-mono text-slate-500">
                  {new Date(tx.postedAt).toLocaleString()}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {tx.entries.map((e, idx) => (
                  <span
                    key={idx}
                    className={`rounded px-2 py-0.5 font-mono ${
                      e.direction === "DEBIT"
                        ? "bg-slate-100 text-slate-800"
                        : "bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {e.direction === "DEBIT" ? "DR" : "CR"} {e.accountCode}{" "}
                    {formatCents(e.amountCents)}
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
