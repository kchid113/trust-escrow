import { SignJWT, jwtVerify } from "jose";
import { AuthenticationError, ForbiddenError } from "@/lib/errors";

export const SESSION_COOKIE_NAME = "te_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type SessionRole = "VENDOR" | "DRIVER" | "ARBITER" | "PLATFORM_ADMIN";

export interface SessionPayload {
  userId: string;
  email: string;
  fullName: string;
  platformRole: "USER" | "ARBITER" | "PLATFORM_ADMIN";
  activeRole: SessionRole;
  vendorOrgId?: string | null;
  vendorOrgRole?: "OWNER" | "ADMIN" | "REVIEWER" | "FINANCE" | null;
}

function getSessionSecretKey(): Uint8Array {
  const secret =
    process.env.SESSION_SECRET ??
    (process.env.NODE_ENV === "production"
      ? ""
      : "dev-trust-escrow-session-secret-change-in-production-32bytes");
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be configured with at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSessionSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload> {
  try {
    const { payload } = await jwtVerify(token, getSessionSecretKey(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.userId !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.activeRole !== "string"
    ) {
      throw new AuthenticationError("Invalid session payload");
    }
    return {
      userId: payload.userId,
      email: payload.email,
      fullName: String(payload.fullName ?? ""),
      platformRole: payload.platformRole as SessionPayload["platformRole"],
      activeRole: payload.activeRole as SessionRole,
      vendorOrgId:
        typeof payload.vendorOrgId === "string" ? payload.vendorOrgId : null,
      vendorOrgRole:
        typeof payload.vendorOrgRole === "string"
          ? (payload.vendorOrgRole as SessionPayload["vendorOrgRole"])
          : null,
    };
  } catch (err) {
    if (err instanceof AuthenticationError) {
      throw err;
    }
    throw new AuthenticationError("Session token is invalid or expired");
  }
}

export function getSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

/**
 * Dual-gate check: Demo persona switcher is strictly forbidden in production.
 */
export function isDemoSwitcherEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.ENABLE_DEMO_SWITCHER === "true"
  );
}

export function assertDemoSwitcherEnabled(): void {
  if (!isDemoSwitcherEnabled()) {
    throw new ForbiddenError(
      "Demo role switcher is disabled in this environment",
      "DEMO_SWITCHER_DISABLED"
    );
  }
}

export function assertCronSecret(headerValue: string | null | undefined): void {
  const expected = process.env.CRON_SECRET;
  if (!expected || !headerValue || headerValue !== expected) {
    throw new ForbiddenError("Invalid cron secret", "FORBIDDEN");
  }
}
