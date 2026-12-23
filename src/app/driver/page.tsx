import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DriverDashboardClient } from "@/components/DriverDashboardClient";
import { contractorPayableCode } from "@/domain/ledger/accounts";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function DriverPage() {
  const session = await getOptionalSession();
  if (!session) {
    redirect("/");
  }

  const [user, payableAcct, connections, contracts] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: session.userId } }),
    prisma.ledgerAccount.findUnique({
      where: { code: contractorPayableCode(session.userId, "USD") },
    }),
    prisma.vendorContractorConnection.findMany({
      where: { contractorUserId: session.userId, status: "ACTIVE" },
      include: { vendorOrg: { select: { id: true, name: true, inviteCode: true } } },
    }),
    prisma.contract.findMany({
      where: { contractorUserId: session.userId },
      include: { vendorOrg: { select: { name: true } } },
      orderBy: { contractNumber: "asc" },
    }),
  ]);

  const guaranteedEscrowCents = contracts
    .filter((c) => c.escrowStatus === "FUNDED")
    .reduce((sum, c) => sum + c.amountCents, 0);

  return (
    <AppShell user={session} demoMode={isDemoSwitcherEnabled()}>
      <DriverDashboardClient
        driverName={user.fullName}
        vehicleInfo={user.vehicleInfo}
        availablePayableCents={payableAcct?.balanceCents ?? 0}
        demoBankBalanceCents={user.demoBankBalanceCents}
        guaranteedEscrowCents={guaranteedEscrowCents}
        connectedVendors={connections.map((c) => c.vendorOrg)}
        contracts={contracts.map((c) => ({
          id: c.id,
          contractNumber: c.contractNumber,
          title: c.title,
          vendorName: c.vendorOrg.name,
          status: c.status,
          escrowStatus: c.escrowStatus,
          amountCents: c.amountCents,
          reviewDeadlineAt: c.reviewDeadlineAt?.toISOString() ?? null,
        }))}
      />
    </AppShell>
  );
}
