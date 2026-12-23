import { AppShell } from "@/components/AppShell";
import { DemoPersonaCards } from "@/components/DemoPersonaCards";
import { getOptionalSession } from "@/lib/api-handler";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function HomePage() {
  const session = await getOptionalSession();
  const demoMode = isDemoSwitcherEnabled();

  const steps = [
    [
      "1. Set Terms & Proof",
      "The vendor sets the trip agreement and picks what proof the driver must share (like location check-in, passenger code, and a receipt photo).",
    ],
    [
      "2. Driver Agrees Upfront",
      "The driver reads the exact pay and proof checklist and signs before starting—so there are zero surprises later.",
    ],
    [
      "3. Money Held Safely",
      "The vendor deposits the trip fare upfront into TrustEscrow. The money is locked so the driver knows their pay is guaranteed.",
    ],
    [
      "4. Driver Uploads Proof",
      "After completing the trip, the driver uploads each required proof item and submits it for review.",
    ],
    [
      "5. Both Sides Agree",
      "The vendor checks the proof and clicks Approve (and if the vendor ghosts, the driver gets auto-paid after 48 hours).",
    ],
    [
      "6. Instant Payout",
      "Held money moves straight into the driver's payout balance, ready to cash out to their bank.",
    ],
  ];

  return (
    <AppShell user={session} demoMode={demoMode}>
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
            Interactive Demo · Fake Money Only
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
            Example Business: MetroExec Travel (Airport Chauffeur Service)
          </span>
        </div>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Guaranteed Pay for Contractors. Verified Work for Companies.
        </h1>
        <p className="mt-3 max-w-3xl text-base text-slate-600">
          When a company hires an independent contractor, both sides take a
          risk: the contractor worries about doing the work and not getting
          paid, and the company worries about paying before the job is proven
          done. <strong className="text-slate-900">TrustEscrow</strong> sits in
          the middle—holding payment safely until the agreed proof is submitted
          and accepted by both sides.
        </p>

        {/* Two-sided plain-English problem/solution */}
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-indigo-800">
              How it protects Vendors (e.g. MetroExec Travel)
            </div>
            <p className="mt-1.5 text-sm text-slate-700">
              Your deposit stays safely on hold until the driver submits every
              required proof item—pickup check-in, passenger code, and drop-off
              receipt—and you approve it.
            </p>
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-emerald-800">
              How it protects Contractors (Drivers)
            </div>
            <p className="mt-1.5 text-sm text-slate-700">
              You see the locked money before you even start driving, terms
              can&apos;t be changed after you sign, and a 48-hour auto-pay timer
              means a vendor can never stall your payout forever.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map(([title, desc]) => (
            <div
              key={title}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
            >
              <div className="text-xs font-bold uppercase tracking-wide text-slate-900">
                {title}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Guided 2-Minute Demo Box */}
      <section className="mt-6 rounded-2xl border border-sky-200 bg-sky-50/70 p-6">
        <div className="text-xs font-bold uppercase tracking-wide text-sky-900">
          New here? Try this 2-minute walkthrough
        </div>
        <ol className="mt-2 grid gap-2 text-sm text-slate-800 sm:grid-cols-3">
          <li className="rounded-lg bg-white/80 p-3 ring-1 ring-sky-100">
            <strong className="text-sky-950">Step A:</strong> Click{" "}
            <strong>Try as Marcus Vance (Driver)</strong> below and open trip{" "}
            <strong className="font-mono">MX-1001</strong> to sign a new trip
            agreement.
          </li>
          <li className="rounded-lg bg-white/80 p-3 ring-1 ring-sky-100">
            <strong className="text-sky-950">Step B:</strong> Use the blue
            guided button inside the trip to switch to{" "}
            <strong>Sarah Chen (Vendor)</strong> and deposit the{" "}
            <strong>$260.00</strong> fare into escrow.
          </li>
          <li className="rounded-lg bg-white/80 p-3 ring-1 ring-sky-100">
            <strong className="text-sky-950">Step C:</strong> Switch back to{" "}
            <strong>Marcus</strong> to upload demo proof, then back to{" "}
            <strong>Sarah</strong> to approve and release payment!
          </li>
        </ol>
      </section>

      <section className="mt-8">
        <div className="mb-4">
          <h2 className="text-xl font-bold text-slate-900">
            Pick an Account to Explore
          </h2>
          <p className="text-sm text-slate-600">
            You can switch between Vendor, Driver, and Dispute Mediator anytime
            using the dropdown in the top bar—nothing uses real money.
          </p>
        </div>
        <DemoPersonaCards />
      </section>
    </AppShell>
  );
}
