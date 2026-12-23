import type { Readable } from "stream";

export interface PutObjectInput {
  storageKey: string;
  body: Buffer;
  contentType: string;
  expectedSha256: string;
  sizeBytes: number;
}

export interface StorageProvider {
  putObject(input: PutObjectInput): Promise<{ storageKey: string; etag: string }>;
  getObjectStream(
    storageKey: string
  ): Promise<{ stream: Readable; sizeBytes: number }>;
  getObjectBuffer(storageKey: string): Promise<Buffer>;
  headObject(
    storageKey: string
  ): Promise<{ exists: boolean; sizeBytes?: number }>;
  deleteObject(storageKey: string): Promise<void>;
  getDownloadUrl(
    storageKey: string,
    evidenceId: string,
    ttlSeconds: number
  ): Promise<string>;
}
