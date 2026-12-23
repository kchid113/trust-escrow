import { NextResponse } from "next/server";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { ForbiddenError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { CreateTemplateSchema } from "@/schemas/api.schema";
import { hashCanonicalJson } from "@/security/crypto";
import { isArbiterSession } from "@/security/rbac";

export async function GET() {
  return withApiHandler(async () => {
    const session = await requireSession();
    const where = isArbiterSession(session)
      ? {}
      : session.vendorOrgId
        ? { organizationId: session.vendorOrgId }
        : { id: "__none__" };

    const templates = await prisma.contractTemplate.findMany({
      where,
      include: {
        activeVersion: {
          include: { requirementDefs: { orderBy: { sortOrder: "asc" } } },
        },
        _count: { select: { versions: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ templates });
  });
}

export async function POST(request: Request) {
  return withApiHandler(async () => {
    const session = await requireSession();
    if (
      !session.vendorOrgId ||
      !["OWNER", "ADMIN"].includes(session.vendorOrgRole ?? "")
    ) {
      throw new ForbiddenError("Only vendor OWNER or ADMIN can create templates");
    }

    const body = CreateTemplateSchema.parse(await request.json());
    const slug = `${body.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}-${Date.now().toString(36)}`;

    const contentHash = hashCanonicalJson({
      title: body.name,
      bodyMarkdown: body.bodyMarkdown,
      placeholderSchema: body.placeholderSchema,
    });

    const created = await prisma.$transaction(async (tx) => {
      const tpl = await tx.contractTemplate.create({
        data: {
          organizationId: session.vendorOrgId!,
          createdByUserId: session.userId,
          name: body.name,
          slug,
          category: body.category,
          description: body.description ?? null,
        },
      });

      const version = await tx.contractTemplateVersion.create({
        data: {
          templateId: tpl.id,
          versionNumber: 1,
          createdByUserId: session.userId,
          title: body.name,
          bodyMarkdown: body.bodyMarkdown,
          placeholderSchemaJson: JSON.stringify(body.placeholderSchema),
          defaultReviewWindowHours: body.defaultReviewWindowHours,
          defaultMaxRevisions: body.defaultMaxRevisions,
          defaultAutoRelease: true,
          contentHash,
          isPublished: true,
          publishedAt: new Date(),
        },
      });

      await tx.contractTemplate.update({
        where: { id: tpl.id },
        data: { activeVersionId: version.id },
      });

      for (let i = 0; i < body.evidentiaryRules.length; i++) {
        const r = body.evidentiaryRules[i];
        await tx.evidentiaryRequirementDef.create({
          data: {
            organizationId: session.vendorOrgId!,
            templateVersionId: version.id,
            code: r.code.toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
            label: r.label,
            instructions: r.instructions,
            stage: r.stage,
            requirementType: r.requirementType,
            isRequired: r.isRequired,
            sortOrder: i + 1,
            configJson: JSON.stringify(r.config ?? {}),
          },
        });
      }

      return tx.contractTemplate.findUniqueOrThrow({
        where: { id: tpl.id },
        include: {
          activeVersion: {
            include: { requirementDefs: { orderBy: { sortOrder: "asc" } } },
          },
        },
      });
    });

    return NextResponse.json({ template: created }, { status: 201 });
  });
}
