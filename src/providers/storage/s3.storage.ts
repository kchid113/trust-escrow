import { AppError } from "@/lib/errors";
import type { Readable } from "stream";
import type { PutObjectInput, StorageProvider } from "./storage.interface";

/**
 * Production StorageProvider Skeleton for AWS S3 / Cloudflare R2 with WORM Object Lock.
 *
 * How to activate real cloud evidence storage later (zero domain service rewrite required):
 * 1. Install `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`.
 * 2. Set environment variables:
 *    - STORAGE_PROVIDER="s3"
 *    - S3_BUCKET="trustescrow-evidence-vault"
 *    - S3_REGION="us-east-1" (or "auto" for Cloudflare R2)
 *    - S3_ENDPOINT (optional for R2/MinIO)
 *    - AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
 * 3. Implement the methods below:
 *    - putObject: PutObjectCommand with ChecksumSHA256, ServerSideEncryption: "AES256",
 *      private ACL, and optional ObjectLockMode: "COMPLIANCE" for legal evidence retention.
 *    - getDownloadUrl: getSignedUrl(s3, new GetObjectCommand({ Bucket, Key, ResponseContentDisposition: "attachment" }), { expiresIn: ttlSeconds }).
 */
export class S3StorageProvider implements StorageProvider {
  private notConfigured(method: string): never {
    throw new AppError(
      "STORAGE_PROVIDER_NOT_CONFIGURED",
      `S3StorageProvider.${method}() is a production skeleton. Install @aws-sdk/client-s3 and configure S3_BUCKET, or set STORAGE_PROVIDER="local" for local MVP mode.`,
      501,
      { provider: "s3", method }
    );
  }

  async putObject(
    _input: PutObjectInput
  ): Promise<{ storageKey: string; etag: string }> {
    this.notConfigured("putObject");
  }

  async getObjectStream(
    _storageKey: string
  ): Promise<{ stream: Readable; sizeBytes: number }> {
    this.notConfigured("getObjectStream");
  }

  async getObjectBuffer(_storageKey: string): Promise<Buffer> {
    this.notConfigured("getObjectBuffer");
  }

  async headObject(
    _storageKey: string
  ): Promise<{ exists: boolean; sizeBytes?: number }> {
    this.notConfigured("headObject");
  }

  async deleteObject(_storageKey: string): Promise<void> {
    this.notConfigured("deleteObject");
  }

  async getDownloadUrl(
    _storageKey: string,
    _evidenceId: string,
    _ttlSeconds: number
  ): Promise<string> {
    this.notConfigured("getDownloadUrl");
  }
}
