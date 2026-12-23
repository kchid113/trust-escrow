import type { AppPrismaClient, PrismaTxClient } from "@/lib/prisma";
import type { StorageProvider } from "@/providers/storage/storage.interface";
import { canonicalJson, sha256Hex } from "@/security/crypto";

export const GENESIS_PREV_HASH = "0".repeat(64);

export interface AppendAuditEventInput {
  organizationId?: string | null;
  contractId?: string | null;
  actorUserId?: string | null;
  actorType?: "USER" | "SYSTEM_CRON" | "PAYMENT_WEBHOOK" | "ARBITER";
  action: string;
  entityType: string;
  entityId: string;
  fromState?: string | null;
  toState?: string | null;
  metadata?: Record<string, unknown>;
  ipAddressHash?: string | null;
  createdAt?: Date;
}

export function computeAuditEventHash(params: {
  contractId: string | null;
  seq: number | null;
  action: string;
  actorKey: string;
  createdAtIso: string;
  payloadHash: string;
  prevHash: string;
}): string {
  const preimage = [
    params.contractId ?? "GLOBAL",
    params.seq !== null ? String(params.seq) : "0",
    params.action,
    params.actorKey,
    params.createdAtIso,
    params.payloadHash,
    params.prevHash,
  ].join("|");
  return sha256Hex(preimage);
}

/**
 * Appends a tamper-evident hash-chained AuditEvent.
 * For contract-scoped events, computes monotonic seq = 1..N linked to the previous eventHash.
 */
export async function appendAuditEvent(
  tx: PrismaTxClient | AppPrismaClient,
  input: AppendAuditEventInput
) {
  const contractId = input.contractId ?? null;
  let seq: number | null = null;
  let prevHash = GENESIS_PREV_HASH;

  if (contractId) {
    const latest = await tx.auditEvent.findFirst({
      where: { contractId, seq: { not: null } },
      orderBy: { seq: "desc" },
      select: { seq: true, eventHash: true },
    });
    seq = (latest?.seq ?? 0) + 1;
    prevHash = latest?.eventHash ?? GENESIS_PREV_HASH;
  }

  const createdAt = input.createdAt ?? new Date();
  const metadataJson = canonicalJson(input.metadata ?? {});
  const payloadHash = sha256Hex(metadataJson);
  const actorType = input.actorType ?? "USER";
  const actorKey = input.actorUserId ?? actorType;

  const eventHash = computeAuditEventHash({
    contractId,
    seq,
    action: input.action,
    actorKey,
    createdAtIso: createdAt.toISOString(),
    payloadHash,
    prevHash,
  });

  return tx.auditEvent.create({
    data: {
      organizationId: input.organizationId ?? null,
      contractId,
      seq,
      actorUserId: input.actorUserId ?? null,
      actorType,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      fromState: input.fromState ?? null,
      toState: input.toState ?? null,
      metadataJson,
      payloadHash,
      prevHash,
      eventHash,
      ipAddressHash: input.ipAddressHash ?? null,
      createdAt,
    },
  });
}

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedEvents: number;
  checkedFiles: number;
  brokenAtSeq?: number;
  reason?: string;
}

/**
 * Recomputes a contract's entire SHA-256 hash chain from genesis (seq = 1..N)
 * and optionally verifies stored evidence files match their recorded fileSha256 digests.
 */
export async function verifyContractAuditChain(
  db: AppPrismaClient,
  contractId: string,
  storage?: StorageProvider
): Promise<AuditChainVerificationResult> {
  const events = await db.auditEvent.findMany({
    where: { contractId, seq: { not: null } },
    orderBy: { seq: "asc" },
  });

  let expectedPrevHash = GENESIS_PREV_HASH;
  let expectedSeq = 1;

  for (const ev of events) {
    if (ev.seq !== expectedSeq) {
      return {
        valid: false,
        checkedEvents: expectedSeq - 1,
        checkedFiles: 0,
        brokenAtSeq: ev.seq ?? expectedSeq,
        reason: `Sequence gap detected: expected seq ${expectedSeq}, found ${ev.seq}`,
      };
    }

    if (ev.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedEvents: expectedSeq - 1,
        checkedFiles: 0,
        brokenAtSeq: ev.seq,
        reason: `Broken prevHash link at seq ${ev.seq}`,
      };
    }

    let recomputedPayloadHash: string;
    try {
      const parsed = JSON.parse(ev.metadataJson);
      recomputedPayloadHash = sha256Hex(canonicalJson(parsed));
    } catch {
      recomputedPayloadHash = sha256Hex(ev.metadataJson);
    }

    if (recomputedPayloadHash !== ev.payloadHash) {
      return {
        valid: false,
        checkedEvents: expectedSeq - 1,
        checkedFiles: 0,
        brokenAtSeq: ev.seq,
        reason: `Payload tamper detected at seq ${ev.seq}`,
      };
    }

    const recomputedEventHash = computeAuditEventHash({
      contractId: ev.contractId,
      seq: ev.seq,
      action: ev.action,
      actorKey: ev.actorUserId ?? ev.actorType,
      createdAtIso: ev.createdAt.toISOString(),
      payloadHash: ev.payloadHash,
      prevHash: ev.prevHash,
    });

    if (recomputedEventHash !== ev.eventHash) {
      return {
        valid: false,
        checkedEvents: expectedSeq - 1,
        checkedFiles: 0,
        brokenAtSeq: ev.seq,
        reason: `Event hash mismatch at seq ${ev.seq}`,
      };
    }

    expectedPrevHash = ev.eventHash;
    expectedSeq += 1;
  }

  let checkedFiles = 0;
  if (storage) {
    const submissions = await db.evidenceSubmission.findMany({
      where: {
        contractId,
        fileStorageKey: { not: null },
        fileSha256: { not: null },
      },
      select: { id: true, fileStorageKey: true, fileSha256: true },
    });

    for (const sub of submissions) {
      const buf = await storage.getObjectBuffer(sub.fileStorageKey!);
      const actualHash = sha256Hex(buf);
      if (actualHash !== sub.fileSha256) {
        return {
          valid: false,
          checkedEvents: events.length,
          checkedFiles,
          reason: `Evidence file hash mismatch for submission ${sub.id}`,
        };
      }
      checkedFiles += 1;
    }
  }

  return {
    valid: true,
    checkedEvents: events.length,
    checkedFiles,
  };
}
