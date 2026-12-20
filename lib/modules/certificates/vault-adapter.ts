import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "@/lib/api/errors";
import { MAX_READ_URL_SECONDS, UPLOAD_RULES } from "@/lib/storage/mediaProvider";

export const MIN_CERTIFICATE_URL_TTL_SECONDS = 300; // 5 minutes
export const MAX_CERTIFICATE_URL_TTL_SECONDS = Math.min(900, MAX_READ_URL_SECONDS); // 15 minutes
export const DEFAULT_CERTIFICATE_URL_TTL_SECONDS = 600; // 10 minutes
export const ALLOWED_VAULT_MIMES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CertificateVaultAdapter {
  readonly providerName: "s3_private" | "supabase_private" | "local_mock";
  createPrivateKey(tenantId: string, mimeType: string, folder?: string): string;
  assertPrivateTenantKey(tenantId: string, storageKey: string): void;
  presignDownload(tenantId: string, storageKey: string, ttlSeconds?: number): Promise<{ url: string; expiresInSeconds: number }>;
}

export function clampSignedUrlTtl(ttlSeconds?: number): number {
  const n = Math.floor(ttlSeconds ?? DEFAULT_CERTIFICATE_URL_TTL_SECONDS);
  if (!Number.isFinite(n)) return DEFAULT_CERTIFICATE_URL_TTL_SECONDS;
  return Math.min(Math.max(n, MIN_CERTIFICATE_URL_TTL_SECONDS), MAX_CERTIFICATE_URL_TTL_SECONDS);
}

export function validateVaultFileMeta(mimeType: string, sizeBytes: number): { ext: string } {
  if (!ALLOWED_VAULT_MIMES.has(mimeType)) {
    throw new ApiError(422, "unsupported_mime_type", `Unsupported certificate artifact MIME type: ${mimeType}`);
  }
  const rule = UPLOAD_RULES[mimeType];
  if (!rule) {
    throw new ApiError(422, "unsupported_mime_type", `No upload policy for ${mimeType}`);
  }
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > Math.min(rule.maxBytes, 15 * 1024 * 1024)) {
    throw new ApiError(422, "invalid_file_size", "Certificate artifact size must be between 1 byte and 15 MB.");
  }
  return { ext: rule.ext };
}

export function computeBufferSha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function assertPrivateTenantStorageKey(tenantId: string, key: string): void {
  if (!UUID_RE.test(tenantId)) throw new ApiError(400, "invalid_tenant");
  const prefix = `tenants/${tenantId}/private/`;
  if (
    !key.startsWith(prefix) ||
    key.includes("..") ||
    key.includes("//") ||
    key.includes("\\") ||
    /[\u0000-\u001f]/.test(key)
  ) {
    throw new ApiError(403, "invalid_storage_key", "Storage key is outside the tenant private certificate vault.");
  }
}

/**
 * Local mock private-vault adapter for unit/integration tests when S3/Supabase Storage
 * is not mounted in the local test environment.
 */
export function createLocalMockVaultAdapter(opts: { unavailable?: boolean } = {}): CertificateVaultAdapter {
  return {
    providerName: "local_mock",
    createPrivateKey(tenantId, mimeType, folder = "certificates") {
      const { ext } = validateVaultFileMeta(mimeType, 1);
      if (!UUID_RE.test(tenantId)) throw new ApiError(400, "invalid_tenant");
      const safeFolder = folder.replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "certificates";
      return `tenants/${tenantId}/private/${safeFolder}/${randomUUID()}.${ext}`;
    },
    assertPrivateTenantKey: assertPrivateTenantStorageKey,
    async presignDownload(tenantId, storageKey, ttlSeconds) {
      if (opts.unavailable) {
        throw new ApiError(503, "storage_unavailable", "Certificate document vault is temporarily unavailable.");
      }
      assertPrivateTenantStorageKey(tenantId, storageKey);
      const expiresInSeconds = clampSignedUrlTtl(ttlSeconds);
      const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
      const sig = createHash("sha256").update(`${tenantId}:${storageKey}:${exp}`).digest("hex").slice(0, 24);
      return {
        url: `mock://vault.local/${storageKey}?expires=${exp}&sig=${sig}`,
        expiresInSeconds,
      };
    },
  };
}
