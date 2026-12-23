"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatRequirementType } from "./format";

interface TemplateSummary {
  id: string;
  name: string;
  category: string;
  description: string | null;
  activeVersion: {
    id: string;
    versionNumber: number;
    bodyMarkdown: string;
    defaultReviewWindowHours: number;
    defaultMaxRevisions: number;
    requirementDefs: Array<{
      id: string;
      code: string;
      label: string;
      stage: string;
      requirementType: string;
      isRequired: boolean;
    }>;
  } | null;
}

const DEFAULT_MARKDOWN = `# Executive Charter Service Agreement

**Trip Code:** {{trip_code}}
**Pickup:** {{pickup_location}} at {{pickup_datetime}}
**Drop-Off:** {{dropoff_location}}
**Agreed Trip Fare:** {{fare_amount}}

The driver agrees to complete the trip safely and submit all required proof. Payment is held upfront before the trip starts and released once both sides approve—or automatically after 48 hours.`;

export function TemplateStudioClient({
  templates,
}: {
  templates: TemplateSummary[];
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("Corporate Shuttle & Hourly Charter");
  const [bodyMarkdown, setBodyMarkdown] = useState(DEFAULT_MARKDOWN);
  const [reviewHours, setReviewHours] = useState(48);
  const [rules, setRules] = useState([
    {
      code: "PICKUP_GPS",
      label: "Pickup Arrival Check-In",
      instructions: "Check in with your location upon arriving at pickup.",
      stage: "PICKUP" as const,
      requirementType: "GPS_TIMESTAMP" as const,
      isRequired: true,
    },
    {
      code: "BOARDING_PIN",
      label: "Passenger Pickup Code",
      instructions: "Enter the 6-digit pickup code from the passenger.",
      stage: "PICKUP" as const,
      requirementType: "SIGNATURE_PIN" as const,
      isRequired: true,
    },
    {
      code: "DROPOFF_PHOTO",
      label: "Drop-Off / Receipt Photo",
      instructions: "Upload a clear odometer or receipt photo on completion.",
      stage: "DROPOFF" as const,
      requirementType: "PHOTO" as const,
      isRequired: true,
    },
    {
      code: "COMPLETION_ATTEST",
      label: "Trip Completion Confirmation",
      instructions: "Confirm the trip finished safely and proof is genuine.",
      stage: "POST_TRIP" as const,
      requirementType: "ATTESTATION" as const,
      isRequired: true,
    },
  ]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [bumpingId, setBumpingId] = useState<string | null>(null);

  async function publishNextVersion(t: TemplateSummary) {
    if (!t.activeVersion) return;
    setBumpingId(t.id);
    setStatusMsg(null);
    try {
      const nextNum = t.activeVersion.versionNumber + 1;
      const res = await fetch(`/api/v1/templates/${t.id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: t.name,
          bodyMarkdown: `${t.activeVersion.bodyMarkdown}\n\n*Updated in Version ${nextNum} — trips already signed keep their original agreed terms.*`,
          defaultReviewWindowHours: t.activeVersion.defaultReviewWindowHours,
          defaultMaxRevisions: t.activeVersion.defaultMaxRevisions,
          evidentiaryRules: t.activeVersion.requirementDefs.map((r) => ({
            code: r.code,
            label: r.label,
            instructions: `Required proof: ${r.label}`,
            stage: r.stage,
            requirementType: r.requirementType,
            isRequired: r.isRequired,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error?.message ?? "Could not save new version");
      } else {
        setStatusMsg(
          `Saved "${t.name}" Version ${data.version.versionNumber}! Trips already signed still keep their original Version ${t.activeVersion.versionNumber} terms.`
        );
        router.refresh();
      }
    } finally {
      setBumpingId(null);
    }
  }

  const previewText = bodyMarkdown
    .replace(/\{\{trip_code\}\}/g, "MX-2001")
    .replace(/\{\{pickup_location\}\}/g, "JFK Terminal 4")
    .replace(/\{\{dropoff_location\}\}/g, "Midtown Manhattan")
    .replace(/\{\{pickup_datetime\}\}/g, "2026-12-25 10:00 EST")
    .replace(/\{\{fare_amount\}\}/g, "$240.00");

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/v1/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          category: "DRIVER_TRAVEL",
          bodyMarkdown,
          defaultReviewWindowHours: reviewHours,
          defaultMaxRevisions: 2,
          placeholderSchema: [
            { key: "trip_code", label: "Trip Code", type: "STRING", required: true },
            { key: "pickup_location", label: "Pickup", type: "ADDRESS", required: true },
            { key: "dropoff_location", label: "Drop-Off", type: "ADDRESS", required: true },
            { key: "pickup_datetime", label: "Pickup Time", type: "DATE", required: true },
            { key: "fare_amount", label: "Fare", type: "CURRENCY", required: true },
          ],
          evidentiaryRules: rules,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error?.message ?? "Failed to publish template");
      } else {
        setStatusMsg(`Published template "${data.template.name}"!`);
        router.refresh();
      }
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Contract Templates &amp; Required Proof
        </h1>
        <p className="text-sm text-slate-600">
          Set up your standard trip agreements and choose what proof drivers
          must submit to get paid. Updating a template never changes trips that
          are already signed.
        </p>
      </div>

      {/* Existing Templates */}
      <div className="grid gap-4 md:grid-cols-2">
        {templates.map((t) => (
          <div
            key={t.id}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900">{t.name}</h2>
              {t.activeVersion && (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                  Version {t.activeVersion.versionNumber} ·{" "}
                  {t.activeVersion.defaultReviewWindowHours}h Auto-Pay
                </span>
              )}
            </div>
            {t.description && (
              <p className="mt-1 text-xs text-slate-600">{t.description}</p>
            )}
            <div className="mt-4 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Proof Required From Driver
              </div>
              {t.activeVersion?.requirementDefs.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-md bg-slate-50 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-slate-800">{r.label}</span>
                  <span className="text-[11px] text-slate-500">
                    {formatRequirementType(r.requirementType)}
                  </span>
                </div>
              ))}
            </div>
            {t.activeVersion && (
              <button
                type="button"
                disabled={bumpingId === t.id}
                onClick={() => void publishNextVersion(t)}
                className="mt-4 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {bumpingId === t.id
                  ? "Saving..."
                  : `Save New Version (v${t.activeVersion.versionNumber + 1})`}
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Create New Template */}
      <form
        onSubmit={handlePublish}
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 className="text-lg font-bold text-slate-900">
          Create a New Contract Template
        </h2>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Template Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Review Time Limit (Auto-pays driver if you don&apos;t respond)
              </label>
              <select
                value={reviewHours}
                onChange={(e) => setReviewHours(Number(e.target.value))}
                className="mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value={24}>24 hours</option>
                <option value={48}>48 hours (Recommended)</option>
                <option value={72}>72 hours</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Agreement Text (use {"{{trip_code}}"}, {"{{fare_amount}}"}, etc.
                for auto-filled trip details)
              </label>
              <textarea
                rows={9}
                value={bodyMarkdown}
                onChange={(e) => setBodyMarkdown(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Required Proof Checklist ({rules.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRules((prev) => [
                      ...prev,
                      {
                        code: `CUSTOM_PROOF_${prev.length + 1}`,
                        label: "Additional Toll / Parking Receipt",
                        instructions: "Upload a photo or PDF of the receipt.",
                        stage: "DROPOFF",
                        requirementType: "PHOTO",
                        isRequired: true,
                      },
                    ])
                  }
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  + Add Proof Item
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {rules.map((r, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">
                        {r.label}
                      </span>{" "}
                      <span className="text-slate-500">
                        ({formatRequirementType(r.requirementType)})
                      </span>
                    </div>
                    {rules.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setRules((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Preview (How the Driver Will See It)
            </div>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
              {previewText}
            </pre>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-4">
          <button
            type="submit"
            disabled={creating}
            className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {creating ? "Saving..." : "Save & Publish Template"}
          </button>
          {statusMsg && (
            <span className="text-sm font-medium text-emerald-700">
              {statusMsg}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
