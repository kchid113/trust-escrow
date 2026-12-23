"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatCents } from "./format";

interface RosterRow {
  id: string;
  inviteEmail: string;
  status: string;
  payoutOnboardingStatus: string;
  contractorName: string | null;
  vehicleInfo: string | null;
  contractCount: number;
  totalReleasedCents: number;
}

export function DriverRosterClient({
  orgName,
  inviteCode,
  rows,
}: {
  orgName: string;
  inviteCode: string;
  rows: RosterRow[];
}) {
  const router = useRouter();
  const [driverEmail, setDriverEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const sharePath = `/connect/${inviteCode}`;

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/v1/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driverEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg(data.error?.message ?? "Failed to create invite");
      } else {
        setMsg(
          `Invite created for ${driverEmail}! Share ${sharePath} or code ${inviteCode}.`
        );
        setDriverEmail("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {orgName} — Connected Driver Roster
          </h1>
          <p className="text-sm text-slate-600">
            Onboard independent contractors via your invite link so you can issue
            escrowed trip contracts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={sharePath}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Open {sharePath}
          </Link>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(
                `${window.location.origin}${sharePath}`
              );
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {copied ? "✓ Link Copied" : "Copy Invite Link"}
          </button>
        </div>
      </div>

      <form
        onSubmit={sendInvite}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="text-sm font-bold text-slate-900">
          Invite Independent Driver by Email
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            required
            placeholder="driver@example.com"
            value={driverEmail}
            onChange={(e) => setDriverEmail(e.target.value)}
            className="w-72 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? "Inviting..." : "Send Invite"}
          </button>
        </div>
        {msg && <p className="mt-2 text-xs font-medium text-emerald-700">{msg}</p>}
      </form>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Contractor</th>
              <th className="px-5 py-3">Vehicle</th>
              <th className="px-5 py-3">Connection</th>
              <th className="px-5 py-3">Payout Rail</th>
              <th className="px-5 py-3">Contracts</th>
              <th className="px-5 py-3 text-right">Released Volume</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-3.5">
                  <div className="font-semibold text-slate-900">
                    {r.contractorName ?? "Pending Registration"}
                  </div>
                  <div className="text-xs text-slate-500">{r.inviteEmail}</div>
                </td>
                <td className="px-5 py-3.5 text-xs text-slate-600">
                  {r.vehicleInfo ?? "—"}
                </td>
                <td className="px-5 py-3.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.status === "ACTIVE"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                  {r.payoutOnboardingStatus}
                </td>
                <td className="px-5 py-3.5 font-mono text-xs">{r.contractCount}</td>
                <td className="px-5 py-3.5 text-right font-mono font-semibold text-slate-900">
                  {formatCents(r.totalReleasedCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
