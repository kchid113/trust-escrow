import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { formatCents, statusBadgeClass } from "@/components/format";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";
import { isArbiterSession } from "@/security/rbac";

export default async function ArbiterPage() {
  const session = await getOptionalSession();
  if (!session || !isArbiterSession(session)) {
    redirect("/");
  }

  const disputes = await prisma.dispute.findMany({
    include: {
      contract: {
        include: {
          vendorOrg: { select: { name: true } },
          contractorUser: { select: { fullName: true } },
        },
      },
      openedByUser: { select: { fullName: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const openDisputes = disputes.filter((d) =>
    ["OPEN", "UNDER_REVIEW"].includes(d.status)
  );
  const frozenCents = openDisputes.reduce(
    (sum, d) => sum + d.contract.amountCents,
    0
  );

  return (
    <AppShell user={session} demoMode={isDemoSwitcherEnabled()}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Platform Arbiter — Dispute Adjudication Queue
          </h1>
          <p className="text-sm text-slate-600">
            Inspect frozen contracts, uploaded proofs, and party statements to
            issue binding Full Release, Split, or Full Refund rulings.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase text-slate-500">
              Open Disputes
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-rose-700">
              {openDisputes.length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase text-slate-500">
              Frozen Escrow Under Review
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
              {formatCents(frozenCents)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase text-slate-500">
              Total Cases
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
              {disputes.length}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Contract</th>
                <th className="px-5 py-3">Parties</th>
                <th className="px-5 py-3">Frozen Escrow</th>
                <th className="px-5 py-3">Reason</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Workbench</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {disputes.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3.5">
                    <div className="font-mono text-xs font-bold text-slate-500">
                      {d.contract.contractNumber}
                    </div>
                    <div className="font-semibold text-slate-900">
                      {d.contract.title}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-700">
                    <div>Vendor: {d.contract.vendorOrg.name}</div>
                    <div>Driver: {d.contract.contractorUser.fullName}</div>
                  </td>
                  <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                    {formatCents(d.contract.amountCents)}
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">
                    <div className="font-semibold text-slate-800">
                      {d.reasonCode}
                    </div>
                    <div className="line-clamp-2 max-w-xs">{d.description}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                        d.status === "RESOLVED" ? "COMPLETED_RELEASED" : "DISPUTED"
                      )}`}
                    >
                      {d.status}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <Link
                      href={`/contracts/${d.contract.id}?tab=dispute`}
                      className="inline-flex rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Adjudicate →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
