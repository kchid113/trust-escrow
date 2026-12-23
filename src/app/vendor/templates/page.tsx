import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { TemplateStudioClient } from "@/components/TemplateStudioClient";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function VendorTemplatesPage() {
  const session = await getOptionalSession();
  if (!session || !session.vendorOrgId) {
    redirect("/");
  }

  const [org, templates] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: session.vendorOrgId } }),
    prisma.contractTemplate.findMany({
      where: { organizationId: session.vendorOrgId },
      include: {
        activeVersion: {
          include: { requirementDefs: { orderBy: { sortOrder: "asc" } } },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <AppShell user={{ ...session, orgName: org.name }} demoMode={isDemoSwitcherEnabled()}>
      <TemplateStudioClient templates={templates} />
    </AppShell>
  );
}
