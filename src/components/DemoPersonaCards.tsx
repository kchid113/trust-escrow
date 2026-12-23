"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const PERSONA_CARDS = [
  {
    email: "sarah@metroexec.com",
    name: "Sarah Chen",
    role: "Vendor · MetroExec Travel",
    dest: "/vendor",
    badge: "VENDOR",
    badgeStyle: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200",
    summary:
      "Create trip contract templates, deposit trip fares from your $5,000 demo bank, check submitted driver proof, and release payouts.",
  },
  {
    email: "marcus@driver.test",
    name: "Marcus Vance",
    role: "Driver · Mercedes-Benz S580",
    dest: "/driver",
    badge: "DRIVER",
    badgeStyle: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    summary:
      "Review and sign trip MX-1001, upload pickup check-in & receipt proof on funded trip MX-1002, fix a blurry receipt on MX-1004, and cash out to your demo bank.",
  },
  {
    email: "elena@driver.test",
    name: "Elena Rostova",
    role: "Driver · Cadillac Escalade",
    dest: "/driver",
    badge: "DRIVER",
    badgeStyle: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    summary:
      "Follow submitted trip MX-1003 (waiting for vendor approval) and track disputed airport trip MX-1005.",
  },
  {
    email: "arbiter@trustescrow.test",
    name: "Devon Park",
    role: "Dispute Mediator · TrustEscrow",
    dest: "/arbiter",
    badge: "MEDIATOR",
    badgeStyle: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    summary:
      "Review disputed trip MX-1005 (contract terms, uploaded proof, and both sides' notes) and decide whether to pay the driver, refund the vendor, or split the fare.",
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
              ? "Opening..."
              : `Try as ${card.name}`}
          </button>
        </div>
      ))}
    </div>
  );
}
