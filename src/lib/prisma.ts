import { Prisma, PrismaClient } from "@prisma/client";
import { LedgerInvariantError } from "./errors";

const APPEND_ONLY_MODELS = new Set([
  "AuditEvent",
  "LedgerEntry",
  "LedgerTransaction",
]);

const MUTATING_OPERATIONS = new Set([
  "update",
  "updateMany",
  "delete",
  "deleteMany",
  "upsert",
]);

function createExtendedPrismaClient(databaseUrl?: string) {
  const base = new PrismaClient(
    databaseUrl
      ? {
          datasources: { db: { url: databaseUrl } },
        }
      : undefined
  );

  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (
            model &&
            APPEND_ONLY_MODELS.has(model) &&
            MUTATING_OPERATIONS.has(operation)
          ) {
            throw new LedgerInvariantError(
              `${model} is strictly append-only; "${operation}" is forbidden`,
              { model, operation }
            );
          }
          return query(args);
        },
      },
    },
  });
}

export type AppPrismaClient = ReturnType<typeof createExtendedPrismaClient>;
export type PrismaTxClient = Parameters<
  Parameters<AppPrismaClient["$transaction"]>[0]
>[0];

const globalForPrisma = globalThis as unknown as {
  prisma?: AppPrismaClient;
  sqlitePragmasApplied?: boolean;
};

export const prisma: AppPrismaClient =
  globalForPrisma.prisma ?? createExtendedPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export function createIsolatedPrismaClient(databaseUrl: string): AppPrismaClient {
  return createExtendedPrismaClient(databaseUrl);
}

/**
 * Configures SQLite for safe concurrent transactional writes:
 * - WAL journal mode
 * - 5-second busy timeout
 * - Strict foreign key enforcement
 */
export async function ensureSqlitePragmas(
  client: AppPrismaClient = prisma
): Promise<void> {
  if (client === prisma && globalForPrisma.sqlitePragmasApplied) {
    return;
  }
  await client.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
  await client.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
  await client.$queryRawUnsafe("PRAGMA foreign_keys = ON;");
  if (client === prisma) {
    globalForPrisma.sqlitePragmasApplied = true;
  }
}

export function isPrismaUniqueConstraintError(
  err: unknown,
  targetField?: string
): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  if (err.code !== "P2002") {
    return false;
  }
  if (!targetField) {
    return true;
  }
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    return target.includes(targetField);
  }
  if (typeof target === "string") {
    return target.includes(targetField);
  }
  return false;
}
