import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { AuthenticationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { LoginSchema } from "@/schemas/api.schema";
import {
  getSessionCookieOptions,
  isDemoSwitcherEnabled,
  signSessionToken,
  type SessionPayload,
} from "@/security/auth";
import { verifyPassword } from "@/security/crypto";

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const body = LoginSchema.parse(await request.json());
    const user = await prisma.user.findUnique({
      where: { email: body.email.toLowerCase() },
      include: { memberships: { include: { organization: true }, take: 1 } },
    });

    if (!user || !user.passwordHash || !verifyPassword(body.password, user.passwordHash)) {
      throw new AuthenticationError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const membership = user.memberships[0] ?? null;
    const activeRole =
      user.platformRole === "ARBITER"
        ? "ARBITER"
        : user.platformRole === "PLATFORM_ADMIN"
          ? "PLATFORM_ADMIN"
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
      demoMode: isDemoSwitcherEnabled(),
    });
    res.cookies.set({ ...getSessionCookieOptions(), value: token });
    return res;
  });
}
