"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface Props {
  templates: Array<{
    versionId: string;
    name: string;
    versionNumber: number;
    ruleCount: number;
  }>;
  drivers: Array<{
    userId: string;
    fullName: string;
    email: string;
    vehicleInfo: string | null;
  }>;
}

export function NewContractClient({ templates, drivers }: Props) {
  const router = useRouter();
  const [templateVersionId, setTemplateVersionId] = useState(
    templates[0]?.versionId ?? ""
  );
  const [contractorUserId, setContractorUserId] = useState(
    drivers[0]?.userId ?? ""
  );
  const [title, setTitle] = useState("JFK Terminal 4 -> Four Seasons Midtown");
  const [fareDollars, setFareDollars] = useState("275.00");
  const [pickupLocation, setPickupLocation] = useState(
    "JFK International Airport, Terminal 4 Arrivals"
  );
  const [dropoffLocation, setDropoffLocation] = useState(
    "Four Seasons Hotel, 57 E 57th St, New York, NY"
  );
  const [pickupDatetime, setPickupDatetime] = useState("2026-12-26 16:00 EST");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const amountCents = Math.round(parseFloat(fareDollars) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 100) {
      setError("Enter a valid fare of at least $1.00");
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch("/api/v1/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateVersionId,
          contractorUserId,
          title,
          amountCents,
          placeholderValues: {
            pickup_location: pickupLocation,
            dropoff_location: dropoffLocation,
            pickup_datetime: pickupDatetime,
            wait_time_rate: "$1.50/min after 15-min grace period",
            cancellation_window_hours: 2,
            late_cancel_fee_percent: 25,
            no_show_fee_percent: 50,
          },
          jobMetadata: {
            pickupLocation,
            dropoffLocation,
            scheduledPickupAt: pickupDatetime,
            pickupLatLng: { lat: 40.6413, lng: -73.7781 },
            dropoffLatLng: { lat: 40.7623, lng: -73.9713 },
          },
          sendImmediately: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to create contract");
      } else {
        router.push(`/contracts/${data.contract.id}`);
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-2xl font-bold text-slate-900">
        Create &amp; Send Escrowed Trip Contract
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        Sending freezes a SHA-256 snapshot of the boilerplate terms and
        evidentiary checklist for the selected driver to inspect and sign.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Contract Template
            </label>
            <select
              value={templateVersionId}
              onChange={(e) => setTemplateVersionId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {templates.map((t) => (
                <option key={t.versionId} value={t.versionId}>
                  {t.name} (v{t.versionNumber} · {t.ruleCount} proofs)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Connected Driver
            </label>
            <select
              value={contractorUserId}
              onChange={(e) => setContractorUserId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {drivers.map((d) => (
                <option key={d.userId} value={d.userId}>
                  {d.fullName} ({d.vehicleInfo ?? d.email})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">
              Trip Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Escrow Fare (USD)
            </label>
            <input
              type="text"
              value={fareDollars}
              onChange={(e) => setFareDollars(e.target.value)}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Pickup Location
          </label>
          <input
            type="text"
            value={pickupLocation}
            onChange={(e) => setPickupLocation(e.target.value)}
            required
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Drop-Off Location
            </label>
            <input
              type="text"
              value={dropoffLocation}
              onChange={(e) => setDropoffLocation(e.target.value)}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Scheduled Pickup
            </label>
            <input
              type="text"
              value={pickupDatetime}
              onChange={(e) => setPickupDatetime(e.target.value)}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {submitting
            ? "Freezing Snapshot & Sending..."
            : "Freeze Snapshot & Send to Driver for Signature"}
        </button>
      </form>
    </div>
  );
}
