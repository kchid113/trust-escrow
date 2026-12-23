"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface Props {
  inviteCode: string;
  vendorName: string;
  signedInEmail: string | null;
  currentVehicle: string | null;
}

export function ConnectInviteClient({
  inviteCode,
  vendorName,
  signedInEmail,
  currentVehicle,
}: Props) {
  const router = useRouter();
  const [vehicleInfo, setVehicleInfo] = useState(currentVehicle ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function acceptConnection(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode,
          vehicleInfo: vehicleInfo.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to connect");
        return;
      }
      router.push("/driver");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
        Verified Vendor Invite
      </span>
      <h1 className="mt-3 text-2xl font-bold text-slate-900">
        Connect to {vendorName}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        Invite Code: <code className="font-mono font-bold text-slate-900">{inviteCode}</code>
      </p>

      {!signedInEmail ? (
        <div className="mt-6 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <p className="text-slate-700">
            Sign in or register as a contractor/driver first to accept this
            vendor connection.
          </p>
          <div className="flex gap-2">
            <Link
              href="/login"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800"
            >
              Create Driver Account
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={acceptConnection} className="mt-6 space-y-4">
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            Connecting as <strong>{signedInEmail}</strong>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Vehicle / Contractor Profile
            </label>
            <input
              type="text"
              value={vehicleInfo}
              onChange={(e) => setVehicleInfo(e.target.value)}
              placeholder="e.g. 2025 Mercedes-Benz S580 · TLC #592841"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {error && (
            <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? "Connecting..." : `Accept Connection to ${vendorName}`}
          </button>
        </form>
      )}
    </div>
  );
}
