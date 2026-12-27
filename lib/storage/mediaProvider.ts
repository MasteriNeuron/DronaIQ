import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export type Visibility = "public" | "private";

export interface MediaConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public CDN/bucket base URL for `public/` objects, e.g. https://media.dronaiq.in */
  publicBaseUrl?: string;
}

export function mediaConfigFromEnv(env: Record<string, string | undefined> = process.env): MediaConfig {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`${k} is not configured`);
    return v;
  };
  return {
    endpoint: need("S3_ENDPOINT"), region: need("S3_REGION"), bucket: need("S3_BUCKET_NAME"),
    accessKeyId: need("S3_ACCESS_KEY_ID"), secretAccessKey: need("S3_SECRET_ACCESS_KEY"),
    publicBaseUrl: env.S3_PUBLIC_BASE_URL,
  };
}

export const UPLOAD_RULES: Record<string, { ext: string; maxBytes: number }> = {
  "image/jpeg": { ext: "jpg", maxBytes: 8 * 1024 * 1024 },
  "image/png": { ext: "png", maxBytes: 8 * 1024 * 1024 },
  "image/webp": { ext: "webp", maxBytes: 8 * 1024 * 1024 },
  "image/avif": { ext: "avif", maxBytes: 8 * 1024 * 1024 },
  "application/pdf": { ext: "pdf", maxBytes: 15 * 1024 * 1024 },
  "video/mp4": { ext: "mp4", maxBytes: 100 * 1024 * 1024 },
};

export const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
export const MAX_READ_URL_SECONDS = 900;

export class MediaPolicyError extends Error {
  constructor(message: string) { super(message); this.name = "MediaPolicyError"; }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createMediaProvider(config: MediaConfig, client?: S3Client) {
  const s3 =
    client ??
    new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      forcePathStyle: true, // B2 and R2 both accept path-style
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });

  const prefix = (tenantId: string, v: Visibility) => `tenants/${tenantId}/${v}/`;

  /** Keys are always tenants/<tenantId>/<public|private>/<uuid>.<ext>; the client never picks the path. */
  function assertTenantKey(tenantId: string, key: string, visibility?: Visibility) {
    if (!UUID_RE.test(tenantId)) throw new MediaPolicyError("invalid tenant");
    const ok = visibility
      ? key.startsWith(prefix(tenantId, visibility))
      : key.startsWith(prefix(tenantId, "public")) || key.startsWith(prefix(tenantId, "private"));
    if (!ok || key.includes("..") || key.includes("//") || key.includes("\\")) {
      throw new MediaPolicyError("object key is outside the tenant's storage prefix");
    }
  }

  return {
    keyFor(tenantId: string, visibility: Visibility, contentType: string): string {
      const rule = UPLOAD_RULES[contentType];
      if (!rule) throw new MediaPolicyError("unsupported content type");
      if (!UUID_RE.test(tenantId)) throw new MediaPolicyError("invalid tenant");
      return `${prefix(tenantId, visibility)}${randomUUID()}.${rule.ext}`;
    },

    assertTenantKey,

    async presignUpload(input: {
      tenantId: string; visibility: Visibility; contentType: string; size: number; expiresIn?: number;
    }) {
      const rule = UPLOAD_RULES[input.contentType];
      if (!rule) throw new MediaPolicyError("unsupported content type");
      if (!Number.isInteger(input.size) || input.size <= 0 || input.size > rule.maxBytes) {
        throw new MediaPolicyError("file size is not allowed");
      }
      const key = this.keyFor(input.tenantId, input.visibility, input.contentType);
      const cache = input.visibility === "public" ? PUBLIC_CACHE_CONTROL : "private, no-store";
      const url = await getSignedUrl(
        s3,
        new PutObjectCommand({
          Bucket: config.bucket, Key: key, ContentType: input.contentType, ContentLength: input.size, CacheControl: cache,
        }),
        { expiresIn: Math.min(input.expiresIn ?? 300, 600) },
      );
      // The client MUST send exactly these headers; they are part of the signature.
      return { key, url, method: "PUT" as const, headers: { "Content-Type": input.contentType, "Cache-Control": cache } };
    },

    /** Like presignUpload, but for a key the server already chose (and recorded) for a private upload. The exact size and type are part of the signature. */
    async presignUploadForKey(input: { tenantId: string; key: string; contentType: string; size: number; expiresIn?: number }) {
      assertTenantKey(input.tenantId, input.key, "private");
      const rule = UPLOAD_RULES[input.contentType];
      if (!rule) throw new MediaPolicyError("unsupported content type");
      if (!Number.isInteger(input.size) || input.size <= 0 || input.size > rule.maxBytes) throw new MediaPolicyError("file size is not allowed");
      const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: config.bucket, Key: input.key, ContentType: input.contentType, ContentLength: input.size, CacheControl: "private, no-store" }), { expiresIn: Math.min(input.expiresIn ?? 300, 600) });
      return { url, method: "PUT" as const, headers: { "Content-Type": input.contentType, "Cache-Control": "private, no-store" } };
    },

    /** Short-lived read URL for private records (never longer than 15 minutes). */
    async presignRead(input: { tenantId: string; key: string; expiresIn?: number; contentDisposition?: string; contentType?: string }) {
      assertTenantKey(input.tenantId, input.key);
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: config.bucket, Key: input.key, ResponseContentDisposition: input.contentDisposition, ResponseContentType: input.contentType }), {
        expiresIn: Math.min(Math.max(input.expiresIn ?? 300, 30), MAX_READ_URL_SECONDS),
      });
    },

    /**
     * Server-side read-back of a stored object: streams it once to count bytes and compute SHA-256, and keeps the first bytes so the caller can
     * check the file type. Stops reading past `maxBytes`. Used to confirm an upload really is what the client said it was.
     */
    async inspectObject(input: { tenantId: string; key: string; maxBytes: number }): Promise<{ exists: boolean; size: number; sha256: string; head: Uint8Array; tooLarge: boolean }> {
      assertTenantKey(input.tenantId, input.key);
      let res;
      try { res = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: input.key })); }
      catch (e) { if ((e as { name?: string }).name === "NoSuchKey" || (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return { exists: false, size: 0, sha256: "", head: new Uint8Array(), tooLarge: false }; throw e; }
      const hash = createHash("sha256"); let size = 0; let head = new Uint8Array(0);
      const body = res.Body as AsyncIterable<Uint8Array> | undefined;
      if (!body) return { exists: false, size: 0, sha256: "", head, tooLarge: false };
      for await (const chunk of body) {
        if (head.length < 16) head = new Uint8Array([...head, ...chunk.subarray(0, 16 - head.length)]);
        size += chunk.length; if (size > input.maxBytes) return { exists: true, size, sha256: "", head, tooLarge: true };
        hash.update(chunk);
      }
      return { exists: true, size, sha256: hash.digest("hex"), head, tooLarge: false };
    },

    /** Size and type of a stored object (used to verify an upload the server did not see). */
    async headObject(input: { tenantId: string; key: string }) {
      assertTenantKey(input.tenantId, input.key);
      const r = await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: input.key }));
      return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType ?? null };
    },

    /** Reads at most `maxBytes` of an object (the whole object when it is smaller). */
    async readObject(input: { tenantId: string; key: string; maxBytes: number }): Promise<Uint8Array> {
      assertTenantKey(input.tenantId, input.key);
      const r = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: input.key, Range: `bytes=0-${Math.max(0, input.maxBytes - 1)}` }));
      if (!r.Body) throw new MediaPolicyError("object has no content");
      return r.Body.transformToByteArray();
    },

    /** Every stored object of one school (public and private), for the offboarding archive. */
    async listTenantObjects(tenantId: string): Promise<{ key: string; size: number }[]> {
      if (!UUID_RE.test(tenantId)) throw new MediaPolicyError("invalid tenant");
      const out: { key: string; size: number }[] = [];
      let token: string | undefined;
      do {
        const r = await s3.send(new ListObjectsV2Command({ Bucket: config.bucket, Prefix: `tenants/${tenantId}/`, ContinuationToken: token }));
        for (const o of r.Contents ?? []) if (o.Key) out.push({ key: o.Key, size: Number(o.Size ?? 0) });
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return out;
    },

    async *streamObject(tenantId: string, key: string): AsyncGenerator<Uint8Array> {
      assertTenantKey(tenantId, key);
      const r = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
      if (!r.Body) throw new MediaPolicyError("object has no content");
      yield* r.Body as AsyncIterable<Uint8Array>;
    },

    /** Server-side copy from a tenant's private/ object to the SAME file name in public/. The only way an object becomes public. */
    async copyToPublic(input: { tenantId: string; privateKey: string; publicKey: string; contentType: string }) {
      assertTenantKey(input.tenantId, input.privateKey, "private");
      assertTenantKey(input.tenantId, input.publicKey, "public");
      if (input.privateKey.slice(input.privateKey.lastIndexOf("/")) !== input.publicKey.slice(input.publicKey.lastIndexOf("/"))) throw new MediaPolicyError("file names must match");
      await s3.send(new CopyObjectCommand({
        Bucket: config.bucket, Key: input.publicKey, CopySource: `${config.bucket}/${input.privateKey.split("/").map(encodeURIComponent).join("/")}`,
        MetadataDirective: "REPLACE", ContentType: input.contentType, CacheControl: PUBLIC_CACHE_CONTROL,
      }));
    },

    /**
     * Takes a legacy PUBLIC object out of public storage: server-side copy to the SAME file name in the tenant's private/ folder, then delete the
     * public copy. Repeatable: if the public object is already gone and the private copy exists, nothing happens.
     */
    async moveToPrivate(input: { tenantId: string; publicKey: string }) {
      assertTenantKey(input.tenantId, input.publicKey, "public");
      const privateKey = input.publicKey.replace("/public/", "/private/");
      assertTenantKey(input.tenantId, privateKey, "private");
      try {
        await s3.send(new CopyObjectCommand({
          Bucket: config.bucket, Key: privateKey, CopySource: `${config.bucket}/${input.publicKey.split("/").map(encodeURIComponent).join("/")}`,
        }));
      } catch (e) {
        const missing = (e as { name?: string }).name === "NoSuchKey" || (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404;
        if (!missing) throw e;
        await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: privateKey }));   // throws if neither copy exists, so the event is retried / dead-lettered
      }
      await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: input.publicKey }));
    },

    /**
     * Rollback of moveToPrivate: copies the private object back to the SAME file name in public/ and keeps the private copy. Only the stored
     * bytes come back; whether anything is shown is decided by the database, which this never touches. Repeatable.
     */
    async restoreToPublic(input: { tenantId: string; publicKey: string }) {
      assertTenantKey(input.tenantId, input.publicKey, "public");
      const privateKey = input.publicKey.replace("/public/", "/private/");
      assertTenantKey(input.tenantId, privateKey, "private");
      await s3.send(new CopyObjectCommand({ Bucket: config.bucket, Key: input.publicKey, CopySource: `${config.bucket}/${privateKey.split("/").map(encodeURIComponent).join("/")}` }));
    },

    /** True when an object is still reachable under the tenant's public/ prefix (used to verify a cutover really removed it). */
    async publicObjectExists(input: { tenantId: string; publicKey: string }): Promise<boolean> {
      assertTenantKey(input.tenantId, input.publicKey, "public");
      try {
        await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: input.publicKey }));
        return true;
      } catch (e) {
        const missing = (e as { name?: string }).name === "NotFound" || (e as { name?: string }).name === "NoSuchKey" || (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404;
        if (missing) return false;
        throw e;
      }
    },

    /** Deleting a missing object is not an error (the call is repeatable). */
    async deleteObject(input: { tenantId: string; key: string }) {
      assertTenantKey(input.tenantId, input.key);
      await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: input.key }));
    },

    /** Stable cacheable URL, only for objects under the tenant's public/ prefix. */
    publicUrl(tenantId: string, key: string): string {
      assertTenantKey(tenantId, key, "public");
      if (!config.publicBaseUrl) throw new Error("S3_PUBLIC_BASE_URL is not configured");
      return `${config.publicBaseUrl.replace(/\/$/, "")}/${key}`;
    },
  };
}

let singleton: ReturnType<typeof createMediaProvider> | null = null;
export function getMediaProvider() {
  return (singleton ??= createMediaProvider(mediaConfigFromEnv()));
}
