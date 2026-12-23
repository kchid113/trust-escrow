import { AppError } from "@/lib/errors";

export const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export type AllowedEvidenceMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf";

/**
 * Inspects file magic bytes (never trusting Content-Type headers or extensions).
 * Explicitly blocks SVG, HTML, JS, scripts, and executables.
 */
export function detectAllowedMimeFromMagicBytes(
  buf: Buffer
): AllowedEvidenceMime | null {
  if (buf.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  // PDF: %PDF-
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }

  return null;
}

export function validateEvidenceFileBuffer(
  buf: Buffer,
  allowedMimes?: readonly AllowedEvidenceMime[]
): { detectedMime: AllowedEvidenceMime; sizeBytes: number } {
  if (buf.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Uploaded file is empty", 400);
  }
  if (buf.length > MAX_EVIDENCE_FILE_BYTES) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      `File size (${buf.length} bytes) exceeds 10 MB limit`,
      413,
      { sizeBytes: buf.length, maxBytes: MAX_EVIDENCE_FILE_BYTES }
    );
  }

  const detectedMime = detectAllowedMimeFromMagicBytes(buf);
  if (!detectedMime) {
    throw new AppError(
      "INVALID_FILE_SIGNATURE",
      "Unsupported or spoofed file type; only JPEG, PNG, WebP, and PDF are allowed",
      415
    );
  }

  if (allowedMimes && allowedMimes.length > 0 && !allowedMimes.includes(detectedMime)) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      `Detected MIME "${detectedMime}" is not allowed for this evidentiary requirement`,
      415,
      { detectedMime, allowedMimes }
    );
  }

  return { detectedMime, sizeBytes: buf.length };
}
