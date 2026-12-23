import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiHandler } from "@/lib/api-handler";
import { BusinessRuleError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import {
  getSessionCookieOptions,
  isDemoSwitcherEnabled,
  signSessionToken,
  type SessionPayload,
} from "@/security/auth";
import { hashPassword } from "@/security/crypto";

const RegisterSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  role: z.enum(["VENDOR", "DRIVER"]),
  organizationName: z.string().min(2).max(120).optional(),
  vehicleInfo: z.string().max(160).optional(),
});

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const body = RegisterSchema.parse(await request.json());
    const email = body.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new BusinessRuleError(
        "EMAIL_ALREADY_REGISTERED",
        "An account with this email already exists"
      );
    }

    if (body.role === "VENDOR" && !body.organizationName?.trim()) {
      throw new BusinessRuleError(
        "ORGANIZATION_NAME_REQUIRED",
        "Vendor accounts require an organization name"
      );
    }

    const passwordHash = hashPassword(body.password);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: body.fullName.trim(),
          vehicleInfo: body.role === "DRIVER" ? body.vehicleInfo ?? null : null,
          platformRole: "USER",
        },
      });

      let org: { id: string; name: string; inviteCode: string } | null = null;
      if (body.role === "VENDOR") {
        const orgName = body.organizationName!.trim();
        const slug = `${orgName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")}-${crypto.randomBytes(2).toString("hex")}`;
        const inviteCode = `${orgName
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 6)
          .toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

        org = await tx.organization.create({
          data: {
            name: orgName,
            slug,
            inviteCode,
            demoBankBalanceCents: 500_000, // $5,000 simulated starting demo funds
          },
          select: { id: true, name: true, inviteCode: true },
        });

        await tx.organizationMember.create({
          data: {
            organizationId: org.id,
            userId: user.id,
            role: "OWNER",
          },
        });
      }

      return { user, org };
    });

    const payload: SessionPayload = {
      userId: created.user.id,
      email: created.user.email,
      fullName: created.user.fullName,
      platformRole: "USER",
      activeRole: body.role,
      vendorOrgId: created.org?.id ?? null,
      vendorOrgRole: created.org ? "OWNER" : null,
    };

    const token = await signSessionToken(payload);
    const res = NextResponse.json(
      {
        user: {
          ...payload,
          orgName: created.org?.name ?? null,
          inviteCode: created.org?.inviteCode ?? null,
        },
        demoMode: isDemoSwitcherEnabled(),
      },
      { status: 201 }
    );
    res.cookies.set({ ...getSessionCookieOptions(), value: token });
    return res;
  });
}
