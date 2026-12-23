import { IdempotencyConflictError, ValidationError } from "@/lib/errors";
import {
  isPrismaUniqueConstraintError,
  prisma,
  type AppPrismaClient,
} from "@/lib/prisma";
import { hashCanonicalJson } from "./crypto";

const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

export interface IdempotentExecutionResult<T> {
  replayed: boolean;
  status: number;
  body: T;
}

/**
 * Executes an API mutation with deterministic Idempotency-Key replay protection.
 * - Identical key + identical payload => replays cached status & body.
 * - Identical key + different payload => throws 409 IDEMPOTENCY_CONFLICT.
 */
export async function executeIdempotent<T>(
  options: {
    scopeKey: string;
    idempotencyKey: string | null | undefined;
    payload: unknown;
    ttlMs?: number;
    db?: AppPrismaClient;
  },
  executor: () => Promise<{ status: number; body: T }>
): Promise<IdempotentExecutionResult<T>> {
  const { scopeKey, idempotencyKey, payload, ttlMs = DEFAULT_TTL_MS } = options;
  const db = options.db ?? prisma;

  if (!idempotencyKey || idempotencyKey.trim().length < 8) {
    throw new ValidationError(
      "Idempotency-Key header is required (minimum 8 characters)"
    );
  }

  const key = idempotencyKey.trim();
  const payloadHash = hashCanonicalJson(payload);

  const existing = await db.idempotencyRecord.findUnique({
    where: { scopeKey_idempotencyKey: { scopeKey, idempotencyKey: key } },
  });

  if (existing) {
    if (existing.requestPayloadHash !== payloadHash) {
      throw new IdempotencyConflictError(key);
    }
    return {
      replayed: true,
      status: existing.responseStatus,
      body: JSON.parse(existing.responseBodyJson) as T,
    };
  }

  const result = await executor();

  try {
    await db.idempotencyRecord.create({
      data: {
        scopeKey,
        idempotencyKey: key,
        requestPayloadHash: payloadHash,
        responseStatus: result.status,
        responseBodyJson: JSON.stringify(result.body),
        expiresAt: new Date(Date.now() + ttlMs),
      },
    });
  } catch (err) {
    if (isPrismaUniqueConstraintError(err)) {
      const concurrent = await db.idempotencyRecord.findUnique({
        where: { scopeKey_idempotencyKey: { scopeKey, idempotencyKey: key } },
      });
      if (concurrent) {
        if (concurrent.requestPayloadHash !== payloadHash) {
          throw new IdempotencyConflictError(key);
        }
        return {
          replayed: true,
          status: concurrent.responseStatus,
          body: JSON.parse(concurrent.responseBodyJson) as T,
        };
      }
    }
    throw err;
  }

  return {
    replayed: false,
    status: result.status,
    body: result.body,
  };
}
