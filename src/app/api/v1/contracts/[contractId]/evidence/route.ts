import { NextResponse } from "next/server";
import {
  uploadEvidenceForItem,
  type UploadEvidenceInput,
} from "@/domain/services/evidence.service";
import {
  extractRequestIpHash,
  requireSession,
  withApiHandler,
} from "@/lib/api-handler";
import { ValidationError } from "@/lib/errors";

export async function POST(
  request: Request,
  context: { params: Promise<{ contractId: string }> }
) {
  return withApiHandler(async () => {
    const session = await requireSession();
    const { contractId } = await context.params;
    const contentType = request.headers.get("content-type") ?? "";

    let input: UploadEvidenceInput;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const evidentiaryItemId = String(formData.get("evidentiaryItemId") ?? "");
      if (!evidentiaryItemId) {
        throw new ValidationError("evidentiaryItemId is required");
      }
      const fileEntry = formData.get("file");
      const caption = formData.get("caption");

      let file: { buffer: Buffer; originalName: string } | undefined;
      if (fileEntry && typeof fileEntry !== "string") {
        const arrayBuf = await fileEntry.arrayBuffer();
        file = {
          buffer: Buffer.from(arrayBuf),
          originalName: fileEntry.name || "evidence-upload",
        };
      }

      input = {
        evidentiaryItemId,
        file,
        caption: typeof caption === "string" ? caption : undefined,
      };
    } else {
      const json = (await request.json()) as Partial<UploadEvidenceInput>;
      if (!json.evidentiaryItemId) {
        throw new ValidationError("evidentiaryItemId is required");
      }
      input = {
        evidentiaryItemId: json.evidentiaryItemId,
        latitude: json.latitude,
        longitude: json.longitude,
        gpsAccuracyMeters: json.gpsAccuracyMeters,
        boardingPin: json.boardingPin,
        signatureDataUrl: json.signatureDataUrl,
        attestationText: json.attestationText,
        attestationAccepted: json.attestationAccepted,
        caption: json.caption,
      };
    }

    const submission = await uploadEvidenceForItem(session, contractId, input, {
      ipAddressHash: extractRequestIpHash(request),
    });

    return NextResponse.json({ submission }, { status: 201 });
  });
}
