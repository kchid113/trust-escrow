import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DriverRosterClient } from "@/components/DriverRosterClient";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function VendorDriversPage() {
  const session = await getOptionalSession();
  if (!session || !session.vendorOrgId) {
    redirect("/");
  }

  const [org, connections] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: session.vendorOrgId } }),
    prisma.vendorContractorConnection.findMany({
      where: { vendorOrgId: session.vendorOrgId },
      include: {
        contractorUser: {
          select: { fullName: true, vehicleInfo: true },
        },
        contracts: {
          select: { status: true, amountCents: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const rows = connections.map((c) => ({
    id: c.id,
    inviteEmail: c.inviteEmail,
    status: c.status,
    payoutOnboardingStatus: c.payoutOnboardingStatus,
    contractorName: c.contractorUser?.fullName ?? null,
    vehicleInfo: c.contractorUser?.vehicleInfo ?? null,
    contractCount: c.contracts.length,
    totalReleasedCents: c.contracts
      .filter((ctr) => ctr.status === "COMPLETED_RELEASED")
      .reduce((sum, ctr) => sum + ctr.amountCents, 0),
  }));

  return (
    <AppShell user={{ ...session, orgName: org.name }} demoMode={isDemoSwitcherEnabled()}>
      <DriverRosterClient
        orgName={org.name}
        inviteCode={org.inviteCode}
        rows={rows}
      />
    </AppShell>
  );
}
