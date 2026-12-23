import crypto from "crypto";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { ValidationError } from "@/lib/errors";
import { sha256Hex } from "@/security/crypto";
import type { PutObjectInput, StorageProvider } from "./storage.interface";

const SAFE_KEY_REGEX = /^contracts\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/;

/**
 * Hardened local filesystem storage provider for MVP.
 * - Root directory lives outside public/
 * - Strict key allowlist + resolved path prefix assertion prevents traversal
 * - Atomic POSIX write via temp file + rename
 */
export class LocalDiskStorageProvider implements StorageProvider {
  private readonly rootDir: string;

  constructor(rootDir = process.env.STORAGE_ROOT ?? "./storage") {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(storageKey: string): string {
    if (!SAFE_KEY_REGEX.test(storageKey) || storageKey.includes("..")) {
      throw new ValidationError("Invalid storage key format", { storageKey });
    }
    const resolved = path.resolve(this.rootDir, storageKey);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new ValidationError("Storage path escapes configured root");
    }
    return resolved;
  }

  async putObject(
    input: PutObjectInput
  ): Promise<{ storageKey: string; etag: string }> {
    const computed = sha256Hex(input.body);
    if (computed !== input.expectedSha256) {
      throw new ValidationError("Uploaded payload SHA-256 digest mismatch");
    }
    const targetPath = this.resolveSafePath(input.storageKey);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });

    const tmpPath = `${targetPath}.tmp.${crypto.randomBytes(6).toString("hex")}`;
    await fsp.writeFile(tmpPath, input.body);
    await fsp.rename(tmpPath, targetPath);

    return { storageKey: input.storageKey, etag: computed };
  }

  async getObjectStream(
    storageKey: string
  ): Promise<{ stream: fs.ReadStream; sizeBytes: number }> {
    const targetPath = this.resolveSafePath(storageKey);
    const stat = await fsp.stat(targetPath);
    return {
      stream: fs.createReadStream(targetPath),
      sizeBytes: stat.size,
    };
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    return fsp.readFile(targetPath);
  }

  async headObject(
    storageKey: string
  ): Promise<{ exists: boolean; sizeBytes?: number }> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      const stat = await fsp.stat(targetPath);
      return { exists: true, sizeBytes: stat.size };
    } catch {
      return { exists: false };
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    await fsp.rm(targetPath, { force: true });
  }

  async getDownloadUrl(
    _storageKey: string,
    evidenceId: string
  ): Promise<string> {
    return `/api/v1/evidence/${encodeURIComponent(evidenceId)}/download`;
  }
}
