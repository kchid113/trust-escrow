import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { DemoSwitchSchema } from "@/schemas/api.schema";
import {
  assertDemoSwitcherEnabled,
  getSessionCookieOptions,
  signSessionToken,
  type SessionPayload,
} from "@/security/auth";

const ROLE_DEFAULT_EMAIL: Record<"VENDOR" | "DRIVER" | "ARBITER", string> = {
  VENDOR: "sarah@metroexec.com",
  DRIVER: "marcus@driver.test",
  ARBITER: "arbiter@trustescrow.test",
};

export async function POST(request: Request) {
  return withApiHandler(async () => {
    assertDemoSwitcherEnabled();
    const body = DemoSwitchSchema.parse(await request.json());

    const targetEmail =
      body.email?.toLowerCase() ??
      (body.role ? ROLE_DEFAULT_EMAIL[body.role] : "sarah@metroexec.com");

    const user = await prisma.user.findUnique({
      where: { email: targetEmail },
      include: { memberships: { include: { organization: true }, take: 1 } },
    });
    if (!user) {
      throw new NotFoundError(`Demo persona "${targetEmail}" not found. Run npm run db:seed.`);
    }

    const membership = user.memberships[0] ?? null;
    const activeRole =
      user.platformRole === "ARBITER"
        ? "ARBITER"
        : membership
          ? "VENDOR"
          : "DRIVER";

    const payload: SessionPayload = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: user.platformRole as SessionPayload["platformRole"],
      activeRole,
      vendorOrgId: membership?.organizationId ?? null,
      vendorOrgRole:
        (membership?.role as SessionPayload["vendorOrgRole"]) ?? null,
    };

    const token = await signSessionToken(payload);
    const res = NextResponse.json({
      user: {
        ...payload,
        orgName: membership?.organization.name ?? null,
      },
      demoMode: true,
    });
    res.cookies.set({ ...getSessionCookieOptions(), value: token });
    return res;
  });
}
