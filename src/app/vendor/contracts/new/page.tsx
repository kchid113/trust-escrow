import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { NewContractClient } from "@/components/NewContractClient";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function NewContractPage() {
  const session = await getOptionalSession();
  if (!session || !session.vendorOrgId) {
    redirect("/");
  }

  const [org, templates, connections] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: session.vendorOrgId } }),
    prisma.contractTemplate.findMany({
      where: { organizationId: session.vendorOrgId, activeVersionId: { not: null } },
      include: {
        activeVersion: { include: { _count: { select: { requirementDefs: true } } } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.vendorContractorConnection.findMany({
      where: {
        vendorOrgId: session.vendorOrgId,
        status: "ACTIVE",
        contractorUserId: { not: null },
      },
      include: {
        contractorUser: {
          select: { id: true, fullName: true, email: true, vehicleInfo: true },
        },
      },
    }),
  ]);

  return (
    <AppShell user={{ ...session, orgName: org.name }} demoMode={isDemoSwitcherEnabled()}>
      <NewContractClient
        templates={templates
          .filter((t) => t.activeVersion)
          .map((t) => ({
            versionId: t.activeVersion!.id,
            name: t.name,
            versionNumber: t.activeVersion!.versionNumber,
            ruleCount: t.activeVersion!._count.requirementDefs,
          }))}
        drivers={connections
          .filter((c) => c.contractorUser)
          .map((c) => ({
            userId: c.contractorUser!.id,
            fullName: c.contractorUser!.fullName,
            email: c.contractorUser!.email,
            vehicleInfo: c.contractorUser!.vehicleInfo,
          }))}
      />
    </AppShell>
  );
}
