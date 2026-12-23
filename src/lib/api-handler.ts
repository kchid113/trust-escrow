import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError, AuthenticationError } from "@/lib/errors";
import { ensureSqlitePragmas } from "@/lib/prisma";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type SessionPayload,
} from "@/security/auth";
import { hashIpAddress } from "@/security/crypto";

export async function getOptionalSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  try {
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export async function requireSession(): Promise<SessionPayload> {
  const session = await getOptionalSession();
  if (!session) {
    throw new AuthenticationError("Please sign in to continue");
  }
  return session;
}

export function extractRequestIpHash(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() ?? "127.0.0.1";
  return hashIpAddress(ip);
}

export async function withApiHandler(
  handler: (requestId: string) => Promise<NextResponse>
): Promise<NextResponse> {
  const requestId = `req_${crypto.randomBytes(6).toString("hex")}`;
  try {
    await ensureSqlitePragmas();
    return await handler(requestId);
  } catch (err) {
    if (err instanceof AppError) {
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message: err.message,
            details: err.details,
            requestId,
          },
        },
        { status: err.statusCode }
      );
    }
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Request validation failed",
            details: { issues: err.issues },
            requestId,
          },
        },
        { status: 400 }
      );
    }
    console.error(`[API ${requestId}] Unhandled error:`, err);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred",
          requestId,
        },
      },
      { status: 500 }
    );
  }
}
