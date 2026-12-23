"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const PERSONA_CARDS = [
  {
    email: "sarah@metroexec.com",
    name: "Sarah Chen",
    role: "Vendor Admin · MetroExec Travel",
    dest: "/vendor",
    badge: "VENDOR",
    badgeStyle: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200",
    summary:
      "Author boilerplate contract templates & evidentiary rules, fund escrow from your simulated bank ($5,000), review submitted driver proofs, and release payouts.",
  },
  {
    email: "marcus@driver.test",
    name: "Marcus Vance",
    role: "Independent Chauffeur · S580",
    dest: "/driver",
    badge: "DRIVER",
    badgeStyle: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    summary:
      "Sign frozen contract MX-1001, capture GPS/PIN/photo proofs on funded trip MX-1002, fix blurry receipt v2 on MX-1004, and withdraw payouts to your demo bank.",
  },
  {
    email: "elena@driver.test",
    name: "Elena Rostova",
    role: "Independent Chauffeur · Escalade",
    dest: "/driver",
    badge: "DRIVER",
    badgeStyle: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    summary:
      "Track submitted trip MX-1003 (awaiting 48h SLA review) and follow disputed Teterboro FBO trip MX-1005.",
  },
  {
    email: "arbiter@trustescrow.test",
    name: "Devon Park",
    role: "Platform Arbiter · TrustEscrow",
    dest: "/arbiter",
    badge: "ARBITER",
    badgeStyle: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    summary:
      "Inspect disputed trip MX-1005 (frozen contract, evidence, and party statements) and execute an atomic Full Release, Custom Split, or Full Refund ruling.",
  },
];

export function DemoPersonaCards() {
  const router = useRouter();
  const [loadingEmail, setLoadingEmail] = useState<string | null>(null);

  async function launchAs(email: string, dest: string) {
    setLoadingEmail(email);
    try {
      const res = await fetch("/api/v1/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        router.push(dest);
        router.refresh();
      }
    } finally {
      setLoadingEmail(null);
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {PERSONA_CARDS.map((card) => (
        <div
          key={card.email}
          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold text-slate-900">{card.name}</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${card.badgeStyle}`}
              >
                {card.badge}
              </span>
            </div>
            <p className="mt-0.5 text-xs font-medium text-slate-500">
              {card.role}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {card.summary}
            </p>
          </div>
          <button
            type="button"
            disabled={loadingEmail !== null}
            onClick={() => void launchAs(card.email, card.dest)}
            className="mt-5 inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            {loadingEmail === card.email
              ? "Launching..."
              : `Enter as ${card.name}`}
          </button>
        </div>
      ))}
    </div>
  );
}
