import { AppShell } from "@/components/AppShell";
import { DemoPersonaCards } from "@/components/DemoPersonaCards";
import { getOptionalSession } from "@/lib/api-handler";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function HomePage() {
  const session = await getOptionalSession();
  const demoMode = isDemoSwitcherEnabled();

  const steps = [
    ["1. Boilerplate & Proof Rules", "Vendor defines contract template + typed evidentiary checklist."],
    ["2. Frozen Snapshot Sign", "Driver inspects exact SHA-256 snapshot and signs before work."],
    ["3. Escrow Lock", "Vendor funds segregated double-entry escrow vault; Boarding PIN issued."],
    ["4. Evidence Capture", "Driver uploads GPS, Boarding PIN, receipt photo & attestation."],
    ["5. Dual-Party Acceptance", "Vendor reviews item-by-item (or 48h anti-hostage SLA auto-releases)."],
    ["6. Atomic Settlement", "Escrow zeroes out into Driver Payable -> Bank Withdrawal."],
  ];

  return (
    <AppShell user={session} demoMode={demoMode}>
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
            Local Simulated Banking &amp; Escrow Demo
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 font-mono text-xs text-slate-600">
            PaymentRailProvider: SimulatedEscrowRail (Stripe Connect Skeleton Ready)
          </span>
        </div>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          TrustEscrow — Bilateral Payment Trust for Vendors &amp; Contractors
        </h1>
        <p className="mt-3 max-w-3xl text-slate-600">
          Pre-funded contractual escrow bound to structured evidentiary proof,
          dual-party acceptance, anti-hostage SLA auto-release, and a
          tamper-evident SHA-256 audit chain—pre-seeded with the{" "}
          <strong className="text-slate-900">MetroExec Travel</strong> chauffeur
          escrow scenario.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map(([title, desc]) => (
            <div
              key={title}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
            >
              <div className="text-xs font-bold uppercase tracking-wide text-slate-900">
                {title}
              </div>
              <p className="mt-1 text-xs text-slate-600">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Launch Interactive MetroExec Demo
            </h2>
            <p className="text-sm text-slate-600">
              Switch personas anytime using the top-right bar—all fake accounts
              and double-entry ledger balances persist locally in SQLite.
            </p>
          </div>
        </div>
        <DemoPersonaCards />
      </section>
    </AppShell>
  );
}
