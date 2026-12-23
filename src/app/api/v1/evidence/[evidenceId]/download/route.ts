import { NextResponse } from "next/server";
import { getStorageProvider } from "@/lib/container";
import { requireSession, withApiHandler } from "@/lib/api-handler";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { authorizeContractAction } from "@/security/rbac";

export async function GET(
  _request: Request,
  context: { params: Promise<{ evidenceId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { evidenceId } = await context.params;

    const submission = await prisma.evidenceSubmission.findUnique({
      where: { id: evidenceId },
      include: { contract: true },
    });
    if (!submission || !submission.fileStorageKey) {
      throw new NotFoundError("Evidence file not found");
    }

    authorizeContractAction(session, "READ", submission.contract);

    const storage = getStorageProvider();
    const buffer = await storage.getObjectBuffer(submission.fileStorageKey);
    const safeFilename = (submission.fileOriginalName ?? "evidence").replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": submission.fileMimeType ?? "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      },
    });
  });
}
