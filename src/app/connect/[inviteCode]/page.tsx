import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ConnectInviteClient } from "@/components/ConnectInviteClient";
import { getOptionalSession } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { isDemoSwitcherEnabled } from "@/security/auth";

export default async function ConnectInvitePage(props: {
  params: Promise<{ inviteCode: string }>;
}) {
  const { inviteCode } = await props.params;
  const session = await getOptionalSession();

  const org = await prisma.organization.findUnique({
    where: { inviteCode: inviteCode.trim().toUpperCase() },
  });
  if (!org) {
    notFound();
  }

  const user = session
    ? await prisma.user.findUnique({
        where: { id: session.userId },
        select: { vehicleInfo: true },
      })
    : null;

  return (
    <AppShell user={session} demoMode={isDemoSwitcherEnabled()}>
      <ConnectInviteClient
        inviteCode={org.inviteCode}
        vendorName={org.name}
        signedInEmail={session?.email ?? null}
        currentVehicle={user?.vehicleInfo ?? null}
      />
    </AppShell>
  );
}
