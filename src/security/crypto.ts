import crypto from "crypto";

/**
 * Deterministic canonical JSON serialization (sorted object keys recursively),
 * compatible with RFC 8785 canonical hashing for contract snapshots & audit events.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const body = entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(",");
  return `{${body}}`;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function hashCanonicalJson(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

export function hashSecret(secret: string, existingSalt?: string): {
  hash: string;
  salt: string;
} {
  const salt = existingSalt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .scryptSync(secret, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS)
    .toString("hex");
  return { hash: derived, salt };
}

export function verifySecret(
  candidate: string,
  expectedHash: string,
  salt: string
): boolean {
  const derived = crypto.scryptSync(candidate, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expectedBuf);
}

/**
 * Formats password hash as "scrypt:<salt>:<hex>" for single-column storage.
 */
export function hashPassword(password: string): string {
  const { hash, salt } = hashSecret(password);
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  return verifySecret(password, parts[2], parts[1]);
}

/**
 * Generates a cryptographically random 6-digit Boarding PIN and its salted scrypt hash.
 */
export function generateBoardingPin(): {
  pin: string;
  pinHash: string;
  pinSalt: string;
} {
  const num = crypto.randomInt(0, 1_000_000);
  const pin = String(num).padStart(6, "0");
  const { hash, salt } = hashSecret(pin);
  return { pin, pinHash: hash, pinSalt: salt };
}

export function hashBoardingPin(pin: string): { pinHash: string; pinSalt: string } {
  const { hash, salt } = hashSecret(pin);
  return { pinHash: hash, pinSalt: salt };
}

export function verifyBoardingPin(
  candidatePin: string,
  pinHash: string,
  pinSalt: string
): boolean {
  if (!/^\d{6}$/.test(candidatePin)) {
    return false;
  }
  return verifySecret(candidatePin, pinHash, pinSalt);
}

/**
 * Generates a 256-bit URL-safe invite token and its SHA-256 hash (only the hash is persisted).
 */
export function generateInviteToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: sha256Hex(rawToken) };
}

export function hashIpAddress(ipAddress: string | null | undefined): string | null {
  if (!ipAddress) {
    return null;
  }
  const pepper =
    process.env.IP_HASH_PEPPER ?? "dev-trust-escrow-ip-pepper-change-in-production";
  return sha256Hex(`${pepper}:${ipAddress}`);
}

/**
 * Interpolates {{variable_key}} tokens in template Markdown cleanly.
 */
export function renderTemplateMarkdown(
  templateMarkdown: string,
  values: Record<string, string | number | boolean | null | undefined>
): string {
  return templateMarkdown.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const val = values[key];
    if (val === undefined || val === null) {
      return match;
    }
    return String(val);
  });
}
