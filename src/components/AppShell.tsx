"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

interface AppShellProps {
  user: {
    userId: string;
    email: string;
    fullName: string;
    activeRole: string;
    orgName?: string | null;
  } | null;
  demoMode: boolean;
  children: React.ReactNode;
}

const DEMO_PERSONAS = [
  {
    email: "sarah@metroexec.com",
    label: "Sarah Chen (Vendor)",
    dest: "/vendor",
  },
  {
    email: "marcus@driver.test",
    label: "Marcus Vance (Driver)",
    dest: "/driver",
  },
  {
    email: "elena@driver.test",
    label: "Elena Rostova (Driver)",
    dest: "/driver",
  },
  {
    email: "arbiter@trustescrow.test",
    label: "Devon Park (Arbiter)",
    dest: "/arbiter",
  },
];

export function AppShell({ user, demoMode, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [switching, setSwitching] = useState(false);

  async function switchPersona(email: string, dest: string) {
    setSwitching(true);
    try {
      const res = await fetch("/api/v1/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        if (pathname.startsWith("/contracts/")) {
          router.refresh();
        } else {
          router.push(dest);
          router.refresh();
        }
      }
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2 font-bold tracking-tight">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500 text-xs font-black text-slate-950">
                TE
              </span>
              <span>TrustEscrow</span>
            </Link>

            {user && (
              <nav className="flex items-center gap-1 text-sm">
                {user.activeRole === "VENDOR" && (
                  <>
                    <Link
                      href="/vendor"
                      className={`rounded-md px-3 py-1.5 font-medium transition ${
                        pathname === "/vendor"
                          ? "bg-slate-800 text-white"
                          : "text-slate-300 hover:bg-slate-800 hover:text-white"
                      }`}
                    >
                      Dashboard &amp; Wallet
                    </Link>
                    <Link
                      href="/vendor/templates"
                      className={`rounded-md px-3 py-1.5 font-medium transition ${
                        pathname.startsWith("/vendor/templates")
                          ? "bg-slate-800 text-white"
                          : "text-slate-300 hover:bg-slate-800 hover:text-white"
                      }`}
                    >
                      Template Studio
                    </Link>
                    <Link
                      href="/vendor/drivers"
                      className={`rounded-md px-3 py-1.5 font-medium transition ${
                        pathname.startsWith("/vendor/drivers")
                          ? "bg-slate-800 text-white"
                          : "text-slate-300 hover:bg-slate-800 hover:text-white"
                      }`}
                    >
                      Driver Roster
                    </Link>
                    <Link
                      href="/vendor/contracts/new"
                      className={`rounded-md px-3 py-1.5 font-medium transition ${
                        pathname.startsWith("/vendor/contracts")
                          ? "bg-slate-800 text-white"
                          : "text-slate-300 hover:bg-slate-800 hover:text-white"
                      }`}
                    >
                      + New Contract
                    </Link>
                  </>
                )}
                {user.activeRole === "DRIVER" && (
                  <Link
                    href="/driver"
                    className={`rounded-md px-3 py-1.5 font-medium transition ${
                      pathname === "/driver"
                        ? "bg-slate-800 text-white"
                        : "text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    Driver Trips &amp; Payouts
                  </Link>
                )}
                {user.activeRole === "ARBITER" && (
                  <Link
                    href="/arbiter"
                    className={`rounded-md px-3 py-1.5 font-medium transition ${
                      pathname.startsWith("/arbiter")
                        ? "bg-slate-800 text-white"
                        : "text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    Dispute Queue
                  </Link>
                )}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-3">
            {demoMode && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-xs">
                <span className="font-semibold text-emerald-400">
                  Demo Persona:
                </span>
                <select
                  aria-label="Switch Demo Persona"
                  disabled={switching}
                  value={user?.email ?? ""}
                  onChange={(e) => {
                    const found = DEMO_PERSONAS.find(
                      (p) => p.email === e.target.value
                    );
                    if (found) void switchPersona(found.email, found.dest);
                  }}
                  className="rounded bg-slate-900 px-2 py-1 text-xs text-white outline-none ring-1 ring-slate-700"
                >
                  {!user && <option value="">Select persona...</option>}
                  {DEMO_PERSONAS.map((p) => (
                    <option key={p.email} value={p.email}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <span className="hidden rounded-full bg-slate-800 px-2.5 py-1 font-mono text-[11px] text-slate-300 sm:inline-block">
              Rail: SIMULATED (Stripe-Ready)
            </span>
            {!user ? (
              <Link
                href="/login"
                className="rounded-md bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
              >
                Sign In
              </Link>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await fetch("/api/v1/auth/logout", { method: "POST" });
                  router.push("/");
                  router.refresh();
                }}
                className="rounded-md bg-white/10 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/20"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
