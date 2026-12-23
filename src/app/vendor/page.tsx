import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { VendorDashboardClient } from "@/components/VendorDashboardClient";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function VendorPage() {
  const session = await getOptionalSession();
  if (!session || !session.vendorOrgId) {
    redirect("/");
  }

  const [org, contracts, escrowAccounts, ledgerTransactions] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: session.vendorOrgId } }),
    prisma.contract.findMany({
      where: { vendorOrgId: session.vendorOrgId },
      include: {
        contractorUser: { select: { fullName: true, vehicleInfo: true } },
      },
      orderBy: { contractNumber: "asc" },
    }),
    prisma.ledgerAccount.findMany({
      where: {
        organizationId: session.vendorOrgId,
        accountType: "ESCROW_HOLDING",
      },
    }),
    prisma.ledgerTransaction.findMany({
      where: { contract: { vendorOrgId: session.vendorOrgId } },
      include: { entries: { include: { account: true } } },
      orderBy: { postedAt: "desc" },
      take: 10,
    }),
  ]);

  const lockedEscrowCents = escrowAccounts.reduce(
    (sum, a) => sum + a.balanceCents,
    0
  );
  const awaitingReviewCount = contracts.filter(
    (c) => c.status === "EVIDENCE_SUBMITTED"
  ).length;
  const disputedCount = contracts.filter((c) => c.status === "DISPUTED").length;

  return (
    <AppShell user={{ ...session, orgName: org.name }} demoMode={isDemoSwitcherEnabled()}>
      <VendorDashboardClient
        orgName={org.name}
        inviteCode={org.inviteCode}
        demoBankBalanceCents={org.demoBankBalanceCents}
        lockedEscrowCents={lockedEscrowCents}
        awaitingReviewCount={awaitingReviewCount}
        disputedCount={disputedCount}
        contracts={contracts.map((c) => ({
          id: c.id,
          contractNumber: c.contractNumber,
          title: c.title,
          status: c.status,
          escrowStatus: c.escrowStatus,
          amountCents: c.amountCents,
          reviewDeadlineAt: c.reviewDeadlineAt?.toISOString() ?? null,
          contractorName: c.contractorUser.fullName,
          contractorVehicle: c.contractorUser.vehicleInfo,
        }))}
        ledgerTransactions={ledgerTransactions.map((tx) => ({
          id: tx.id,
          transactionType: tx.transactionType,
          description: tx.description,
          postedAt: tx.postedAt.toISOString(),
          entries: tx.entries.map((e) => ({
            accountCode: e.account.code,
            direction: e.direction,
            amountCents: e.amountCents,
          })),
        }))}
      />
    </AppShell>
  );
}
