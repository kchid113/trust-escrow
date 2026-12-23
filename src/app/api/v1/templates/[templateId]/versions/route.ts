import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { EvidentiaryRuleInputSchema } from "@/schemas/api.schema";
import { hashCanonicalJson } from "@/security/crypto";
import { authorizeTemplateAction } from "@/security/rbac";

const PublishVersionSchema = z.object({
  title: z.string().min(3).max(150).optional(),
  bodyMarkdown: z.string().min(30),
  defaultReviewWindowHours: z.number().int().min(1).max(168).default(48),
  defaultMaxRevisions: z.number().int().min(1).max(3).default(2),
  placeholderSchema: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        type: z.enum(["STRING", "NUMBER", "DATE", "ADDRESS", "CURRENCY"]),
        required: z.boolean().default(true),
      })
    )
    .optional(),
  evidentiaryRules: z.array(EvidentiaryRuleInputSchema).min(1),
});

/**
 * Publishes an immutable v(N+1) version of an existing ContractTemplate.
 * Active or signed contracts bound to prior versions retain their frozen ContractSnapshot untouched.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ templateId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { templateId } = await context.params;

    const template = await prisma.contractTemplate.findUnique({
      where: { id: templateId },
      include: {
        versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      },
    });
    if (!template) {
      throw new NotFoundError("Contract template not found");
    }

    authorizeTemplateAction(session, "WRITE", template);

    const body = PublishVersionSchema.parse(await request.json());
    const latest = template.versions[0];
    const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
    const title = body.title ?? latest?.title ?? template.name;
    const placeholderSchema =
      body.placeholderSchema ??
      (latest ? JSON.parse(latest.placeholderSchemaJson) : []);

    const contentHash = hashCanonicalJson({
      title,
      bodyMarkdown: body.bodyMarkdown,
      placeholderSchema,
    });

    const newVersion = await prisma.$transaction(async (tx) => {
      const version = await tx.contractTemplateVersion.create({
        data: {
          templateId: template.id,
          versionNumber: nextVersionNumber,
          createdByUserId: session.userId,
          title,
          bodyMarkdown: body.bodyMarkdown,
          placeholderSchemaJson: JSON.stringify(placeholderSchema),
          defaultReviewWindowHours: body.defaultReviewWindowHours,
          defaultMaxRevisions: body.defaultMaxRevisions,
          defaultAutoRelease: true,
          contentHash,
          isPublished: true,
          publishedAt: new Date(),
        },
      });

      for (let i = 0; i < body.evidentiaryRules.length; i++) {
        const r = body.evidentiaryRules[i];
        await tx.evidentiaryRequirementDef.create({
          data: {
            organizationId: template.organizationId,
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

      await tx.contractTemplate.update({
        where: { id: template.id },
        data: { activeVersionId: version.id },
      });

      return tx.contractTemplateVersion.findUniqueOrThrow({
        where: { id: version.id },
        include: { requirementDefs: { orderBy: { sortOrder: "asc" } } },
      });
    });

    return NextResponse.json({ version: newVersion }, { status: 201 });
  });
}
