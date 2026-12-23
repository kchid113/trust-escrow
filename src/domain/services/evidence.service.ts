import crypto from "crypto";
import { applyContractTransition } from "@/domain/fsm/contract-fsm";
import type { ContractStatus, EscrowStatus } from "@/domain/fsm/states";
import { evaluateGpsProximity } from "@/domain/rules/evidentiary-evaluator";
import { appendAuditEvent } from "@/domain/services/audit.service";
import { getStorageProvider } from "@/lib/container";
import {
  BusinessRuleError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { prisma, type AppPrismaClient } from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";
import {
  hashCanonicalJson,
  sha256Hex,
  verifyBoardingPin,
} from "@/security/crypto";
import { authorizeContractAction } from "@/security/rbac";
import {
  validateEvidenceFileBuffer,
  type AllowedEvidenceMime,
} from "@/security/upload-sanitizer";

const MAX_BOARDING_PIN_ATTEMPTS = 5;

export interface UploadEvidenceInput {
  evidentiaryItemId: string;
  file?: { buffer: Buffer; originalName: string };
  latitude?: number;
  longitude?: number;
  gpsAccuracyMeters?: number;
  boardingPin?: string;
  signatureDataUrl?: string;
  attestationText?: string;
  attestationAccepted?: boolean;
  caption?: string;
}

export async function uploadEvidenceForItem(
  session: SessionPayload,
  contractId: string,
  input: UploadEvidenceInput,
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const storage = getStorageProvider();

  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: { evidentiaryItems: true },
  });
  if (!contract) {
    throw new NotFoundError("Contract not found");
  }

  authorizeContractAction(session, "UPLOAD_EVIDENCE", contract);

  if (!["ACTIVE_FUNDED", "REVISION_REQUESTED"].includes(contract.status)) {
    throw new BusinessRuleError(
      "EVIDENCE_UPLOAD_LOCKED",
      contract.escrowStatus !== "FUNDED"
        ? "Do not upload evidence until the vendor funds escrow"
        : `Evidence cannot be uploaded while contract is in status "${contract.status}"`
    );
  }

  const item = contract.evidentiaryItems.find(
    (i) => i.id === input.evidentiaryItemId
  );
  if (!item) {
    throw new NotFoundError("Evidentiary checklist item not found on contract");
  }

  // In REVISION_REQUESTED, uploads target the next round (currentSubmissionRound + 1)
  const targetRound =
    contract.status === "REVISION_REQUESTED"
      ? contract.currentSubmissionRound + 1
      : contract.currentSubmissionRound;

  const integrityFlags: string[] = [];
  const metadata: Record<string, unknown> = {
    serverReceivedAt: new Date().toISOString(),
    ...(input.caption ? { caption: input.caption } : {}),
  };

  let fileStorageKey: string | null = null;
  let fileOriginalName: string | null = null;
  let fileMimeType: string | null = null;
  let fileSizeBytes: number | null = null;
  let fileSha256: string | null = null;
  let pinVerified: boolean | null = null;
  let signatureDataHash: string | null = null;
  let attestationAccepted: boolean | null = null;
  let attestationText: string | null = null;

  const itemConfig = JSON.parse(item.configJson || "{}") as {
    maxDistanceMeters?: number;
    acceptedMimeTypes?: AllowedEvidenceMime[];
  };
  const jobMeta = JSON.parse(contract.jobMetadataJson || "{}") as {
    pickupLatLng?: { lat: number; lng: number };
    dropoffLatLng?: { lat: number; lng: number };
  };

  switch (item.requirementType) {
    case "PHOTO":
    case "RECEIPT_DOCUMENT": {
      if (!input.file) {
        throw new ValidationError(
          `A valid file upload is required for "${item.label}"`
        );
      }
      const { detectedMime, sizeBytes } = validateEvidenceFileBuffer(
        input.file.buffer,
        itemConfig.acceptedMimeTypes
      );
      fileSha256 = sha256Hex(input.file.buffer);
      fileMimeType = detectedMime;
      fileSizeBytes = sizeBytes;
      fileOriginalName = input.file.originalName;

      // Cross-contract reuse detection
      const duplicateOnOtherContract = await db.evidenceSubmission.findFirst({
        where: {
          fileSha256,
          contractId: { not: contract.id },
        },
        select: { id: true, contractId: true, createdAt: true },
      });
      if (duplicateOnOtherContract) {
        integrityFlags.push("DUPLICATE_ARTIFACT_CROSS_CONTRACT");
        metadata.duplicateMatchedAt =
          duplicateOnOtherContract.createdAt.toISOString();
      }

      const ext =
        detectedMime === "image/png"
          ? "png"
          : detectedMime === "image/webp"
            ? "webp"
            : detectedMime === "application/pdf"
              ? "pdf"
              : "jpg";
      fileStorageKey = `contracts/${contract.id}/${crypto.randomUUID()}.${ext}`;
      await storage.putObject({
        storageKey: fileStorageKey,
        body: input.file.buffer,
        contentType: detectedMime,
        expectedSha256: fileSha256,
        sizeBytes,
      });
      break;
    }

    case "GPS_TIMESTAMP": {
      if (
        typeof input.latitude !== "number" ||
        typeof input.longitude !== "number"
      ) {
        throw new ValidationError("Latitude and longitude are required");
      }
      const targetCoords =
        item.stage === "PICKUP" ? jobMeta.pickupLatLng : jobMeta.dropoffLatLng;
      const proximity = evaluateGpsProximity({
        submitted: { lat: input.latitude, lng: input.longitude },
        target: targetCoords,
        maxDistanceMeters: itemConfig.maxDistanceMeters,
      });
      metadata.distanceMeters = proximity.distanceMeters;
      metadata.withinRadius = proximity.withinRadius;
      metadata.advisoryLabel = proximity.advisoryLabel;
      if (!proximity.withinRadius) {
        integrityFlags.push("GPS_OUTSIDE_ADVISORY_RADIUS");
      }
      break;
    }

    case "SIGNATURE_PIN": {
      if (input.boardingPin) {
        if (!contract.boardingPinHash || !contract.boardingPinSalt) {
          throw new BusinessRuleError(
            "BOARDING_PIN_NOT_CONFIGURED",
            "No boarding PIN is configured for this contract"
          );
        }
        if (contract.boardingPinAttempts >= MAX_BOARDING_PIN_ATTEMPTS) {
          throw new BusinessRuleError(
            "BOARDING_PIN_LOCKED",
            "Maximum Boarding PIN verification attempts exceeded; use passenger signature fallback or contact vendor"
          );
        }
        const matched = verifyBoardingPin(
          input.boardingPin,
          contract.boardingPinHash,
          contract.boardingPinSalt
        );
        if (!matched) {
          await db.contract.update({
            where: { id: contract.id },
            data: { boardingPinAttempts: { increment: 1 } },
          });
          throw new BusinessRuleError(
            "BOARDING_PIN_INVALID",
            "Incorrect 6-digit Passenger Boarding PIN"
          );
        }
        pinVerified = true;
        metadata.verificationMethod = "BOARDING_PIN";
      } else if (input.signatureDataUrl) {
        signatureDataHash = sha256Hex(input.signatureDataUrl);
        pinVerified = false;
        metadata.verificationMethod = "PASSENGER_SIGNATURE";
      } else {
        throw new ValidationError(
          "Provide either the 6-digit Passenger Boarding PIN or a passenger signature"
        );
      }
      break;
    }

    case "ATTESTATION": {
      if (!input.attestationAccepted) {
        throw new ValidationError("You must check the attestation confirmation");
      }
      attestationAccepted = true;
      attestationText =
        input.attestationText?.trim() ||
        "I certify the trip was completed safely per contract and all uploaded evidence is genuine.";
      break;
    }
  }

  try {
    return await db.$transaction(async (tx) => {
      const submission = await tx.evidenceSubmission.upsert({
        where: {
          evidentiaryItemId_submissionRound: {
            evidentiaryItemId: item.id,
            submissionRound: targetRound,
          },
        },
        update: {
          fileStorageKey,
          fileOriginalName,
          fileMimeType,
          fileSizeBytes,
          fileSha256,
          capturedAt: new Date(),
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          gpsAccuracyMeters: input.gpsAccuracyMeters ?? null,
          pinVerified,
          signatureDataHash,
          attestationText,
          attestationAccepted,
          metadataJson: JSON.stringify(metadata),
          integrityFlagsJson: JSON.stringify(integrityFlags),
          reviewStatus: "SUBMITTED",
          reviewedByUserId: null,
          reviewedAt: null,
          reviewReasonCode: null,
          reviewNote: null,
        },
        create: {
          contractId: contract.id,
          evidentiaryItemId: item.id,
          submittedByUserId: session.userId,
          submissionRound: targetRound,
          fileStorageKey,
          fileOriginalName,
          fileMimeType,
          fileSizeBytes,
          fileSha256,
          capturedAt: new Date(),
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          gpsAccuracyMeters: input.gpsAccuracyMeters ?? null,
          pinVerified,
          signatureDataHash,
          attestationText,
          attestationAccepted,
          metadataJson: JSON.stringify(metadata),
          integrityFlagsJson: JSON.stringify(integrityFlags),
          reviewStatus: "SUBMITTED",
        },
      });

      await appendAuditEvent(tx, {
        organizationId: contract.vendorOrgId,
        contractId: contract.id,
        actorUserId: session.userId,
        actorType: "USER",
        action: "EVIDENCE_UPLOADED",
        entityType: "EvidenceSubmission",
        entityId: submission.id,
        ipAddressHash: options?.ipAddressHash,
        metadata: {
          itemCode: item.code,
          submissionRound: targetRound,
          fileSha256,
          detectedMime: fileMimeType,
          integrityFlags,
        },
      });

      return submission;
    });
  } catch (err) {
    if (fileStorageKey) {
      await storage.deleteObject(fileStorageKey).catch(() => {});
    }
    throw err;
  }
}

export async function submitEvidenceBundle(
  session: SessionPayload,
  contractId: string,
  input: { expectedVersion: number; attestationStatement: string },
  options?: { ipAddressHash?: string | null; db?: AppPrismaClient }
) {
  const db = options?.db ?? prisma;
  const contract = await db.contract.findUnique({
    where: { id: contractId },
    include: {
      snapshot: true,
      evidentiaryItems: { orderBy: { sortOrder: "asc" } },
      evidenceSubmissions: { orderBy: { submissionRound: "desc" } },
      revisionRequests: { orderBy: { submissionRound: "desc" } },
    },
  });
  if (!contract || !contract.snapshot) {
    throw new NotFoundError("Contract or frozen snapshot not found");
  }

  authorizeContractAction(session, "SUBMIT_EVIDENCE", contract);

  const isResubmission = contract.status === "REVISION_REQUESTED";
  if (!isResubmission && contract.status !== "ACTIVE_FUNDED") {
    throw new BusinessRuleError(
      "INVALID_EVIDENCE_SUBMIT_STATE",
      `Cannot submit evidence bundle while contract is "${contract.status}"`
    );
  }

  const nextRound = isResubmission
    ? contract.currentSubmissionRound + 1
    : contract.currentSubmissionRound;

  // Verify every required checklist item has an active valid submission
  // (in a resubmission round, previously APPROVED items carry forward; rejected items must have a new submission in nextRound)
  const latestRevision = contract.revisionRequests[0];
  const rejectedIds = new Set<string>(
    isResubmission && latestRevision
      ? (JSON.parse(latestRevision.rejectedItemIdsJson) as string[])
      : []
  );

  const activeSubmissionRefs: Array<{
    itemId: string;
    submissionId: string;
    fileSha256: string | null;
  }> = [];

  for (const item of contract.evidentiaryItems) {
    if (!item.isRequired) continue;
    const itemSubs = contract.evidenceSubmissions.filter(
      (s) => s.evidentiaryItemId === item.id
    );
    const roundSub = itemSubs.find((s) => s.submissionRound === nextRound);
    const prevApproved = itemSubs.find((s) => s.reviewStatus === "APPROVED");

    if (isResubmission && rejectedIds.has(item.id) && !roundSub) {
      throw new BusinessRuleError(
        "REQUIRED_EVIDENCE_MISSING",
        `Flagged item "${item.label}" requires an updated v${nextRound} upload before resubmitting`
      );
    }

    const effectiveSub = roundSub ?? (isResubmission ? prevApproved : null);
    if (!effectiveSub) {
      throw new BusinessRuleError(
        "REQUIRED_EVIDENCE_MISSING",
        `Required evidentiary item "${item.label}" has not been completed yet`
      );
    }

    activeSubmissionRefs.push({
      itemId: item.id,
      submissionId: effectiveSub.id,
      fileSha256: effectiveSub.fileSha256,
    });
  }

  const evidenceBundleHash = hashCanonicalJson(activeSubmissionRefs);
  const slaHours = isResubmission ? 24 : contract.reviewWindowHours;
  const reviewDeadlineAt = new Date(Date.now() + slaHours * 3600_000);

  return db.$transaction(async (tx) => {
    await tx.dualPartyAcceptance.create({
      data: {
        contractId: contract.id,
        submissionRound: nextRound,
        partyRole: "CONTRACTOR",
        acceptedByUserId: session.userId,
        snapshotHash: contract.snapshot!.sha256Hash,
        evidenceBundleHash,
        attestationStatement: input.attestationStatement,
        ipAddressHash: options?.ipAddressHash ?? null,
      },
    });

    if (isResubmission && latestRevision && !latestRevision.resolvedAt) {
      await tx.revisionRequest.update({
        where: { id: latestRevision.id },
        data: { resolvedAt: new Date() },
      });
    }

    const res = await applyContractTransition({
      tx,
      contractId: contract.id,
      organizationId: contract.vendorOrgId,
      expectedFromStatus: contract.status as ContractStatus,
      expectedEscrowStatus: contract.escrowStatus as EscrowStatus,
      expectedVersion: input.expectedVersion,
      event: isResubmission
        ? "RESUBMIT_EVIDENCE_AND_ATTEST"
        : "SUBMIT_EVIDENCE_AND_ATTEST",
      actorType: "CONTRACTOR",
      actorUserId: session.userId,
      ipAddressHash: options?.ipAddressHash,
      patch: {
        currentSubmissionRound: nextRound,
        reviewDeadlineAt,
      },
      auditMetadata: {
        submissionRound: nextRound,
        evidenceBundleHash,
        reviewDeadlineAt: reviewDeadlineAt.toISOString(),
      },
    });

    return { contract: res.contract, evidenceBundleHash, reviewDeadlineAt };
  });
}
