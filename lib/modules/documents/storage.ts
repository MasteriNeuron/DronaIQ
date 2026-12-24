import { createHash, randomUUID } from "node:crypto";

/** Where vault files live. The database never holds a file; it holds this key, the size and the SHA-256. Keys never reach a browser. */
export interface DocumentStorage {
  readonly providerName: "s3_private" | "local_mock";
  /** A fresh private key under tenants/<tenant>/private/documents/. The client never chooses it. */
  newKey(tenantId: string, mime: string): string;
  /** A one-time signed upload URL: the exact size and type are part of the signature. */
  presignUpload(input: { tenantId: string; key: string; mime: string; size: number }): Promise<{ url: string; method: "PUT"; headers: Record<string, string>; expiresInSeconds: number }>;
  /** Reads the stored object back. */
  inspect(tenantId: string, key: string, maxBytes: number): Promise<{ exists: boolean; size: number; sha256: string; head: Uint8Array; tooLarge: boolean }>;
  /** Short-lived signed read URL, 5 to 15 minutes. `disposition` makes the browser show it inline (preview) or save it (download). */
  presignRead(input: { tenantId: string; key: string; ttlSeconds?: number; restricted?: boolean; filename?: string; disposition: "inline" | "attachment"; mime: string }): Promise<{ url: string; expiresInSeconds: number }>;
  remove(tenantId: string, key: string): Promise<void>;
}

export const MIN_READ_TTL = 300;
export const MAX_READ_TTL = 900;
export const clampReadTtl = (n?: number) => Math.min(MAX_READ_TTL, Math.max(MIN_READ_TTL, Math.floor(Number.isFinite(n) ? (n as number) : 600)));
/** A document restricted by a parent record (safeguarding, support, confidential evidence) gets a link that lives seconds: it must not outlast the person's right to open it. */
export const RESTRICTED_READ_TTL = 60;
export const readTtl = (n: number | undefined, restricted?: boolean) => (restricted ? RESTRICTED_READ_TTL : clampReadTtl(n));

/** The first bytes of a file must match the type the client declared. This is what stops an HTML or script file renamed to .pdf. */
export function magicMatches(mime: string, head: Uint8Array): boolean {
  const h = (i: number) => head[i] ?? -1;
  switch (mime) {
    case "application/pdf": return h(0) === 0x25 && h(1) === 0x50 && h(2) === 0x44 && h(3) === 0x46 && h(4) === 0x2d;
    case "image/png": return h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4e && h(3) === 0x47;
    case "image/jpeg": return h(0) === 0xff && h(1) === 0xd8 && h(2) === 0xff;
    case "image/webp": return h(0) === 0x52 && h(1) === 0x49 && h(2) === 0x46 && h(3) === 0x46 && h(8) === 0x57 && h(9) === 0x45 && h(10) === 0x42 && h(11) === 0x50;
    default: return false;
  }
}

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const safeName = (s: string | undefined) => (s ?? "document").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "document";

/** In-memory storage used by tests and local development. It is not a provider: nothing leaves the process. */
export function createMemoryDocumentStorage() {
  const objects = new Map<string, Uint8Array>();
  const adapter: DocumentStorage & { objects: Map<string, Uint8Array>; put(key: string, bytes: Uint8Array): void } = {
    providerName: "local_mock",
    objects,
    put: (key, bytes) => { objects.set(key, bytes); },
    newKey: (tenantId, mime) => `tenants/${tenantId}/private/documents/${randomUUID()}.${EXT[mime] ?? "bin"}`,
    async presignUpload({ key, mime, size }) { return { url: `memory://${key}`, method: "PUT", headers: { "Content-Type": mime, "Content-Length": String(size) }, expiresInSeconds: 300 }; },
    async inspect(_t, key, maxBytes) {
      const b = objects.get(key);
      if (!b) return { exists: false, size: 0, sha256: "", head: new Uint8Array(), tooLarge: false };
      if (b.length > maxBytes) return { exists: true, size: b.length, sha256: "", head: b.slice(0, 16), tooLarge: true };
      return { exists: true, size: b.length, sha256: createHash("sha256").update(b).digest("hex"), head: b.slice(0, 16), tooLarge: false };
    },
    async presignRead({ key, ttlSeconds, restricted, disposition, filename }) { const e = readTtl(ttlSeconds, restricted); return { url: `memory://${key}?d=${disposition}&n=${encodeURIComponent(safeName(filename))}&e=${e}`, expiresInSeconds: e }; },
    async remove(_t, key) { objects.delete(key); },
  };
  return adapter;
}

type Media = {
  keyFor(tenantId: string, visibility: "public" | "private", contentType: string): string;
  presignUploadForKey(i: { tenantId: string; key: string; contentType: string; size: number; expiresIn?: number }): Promise<{ url: string; method: "PUT"; headers: Record<string, string> }>;
  presignRead(i: { tenantId: string; key: string; expiresIn?: number; contentDisposition?: string; contentType?: string }): Promise<string>;
  inspectObject(i: { tenantId: string; key: string; maxBytes: number }): ReturnType<DocumentStorage["inspect"]>;
  deleteObject(i: { tenantId: string; key: string }): Promise<void>;
  assertTenantKey(tenantId: string, key: string, visibility?: "public" | "private"): void;
};

/**
 * The platform's existing private object storage (lib/storage/mediaProvider), scoped to tenants/<tenant>/private/. Upload URLs are signed for
 * one exact key, size and type, so a client cannot write anywhere else; files are only ever read back through short-lived signed URLs.
 */
export function createS3DocumentStorage(media: Media): DocumentStorage {
  return {
    providerName: "s3_private",
    newKey: (tenantId, mime) => media.keyFor(tenantId, "private", mime).replace("/private/", "/private/documents/"),
    async presignUpload(input) {
      media.assertTenantKey(input.tenantId, input.key, "private");
      const r = await media.presignUploadForKey({ tenantId: input.tenantId, key: input.key, contentType: input.mime, size: input.size, expiresIn: 300 });
      return { url: r.url, method: "PUT", headers: r.headers, expiresInSeconds: 300 };
    },
    inspect: (tenantId, key, maxBytes) => { media.assertTenantKey(tenantId, key, "private"); return media.inspectObject({ tenantId, key, maxBytes }); },
    async presignRead({ tenantId, key, ttlSeconds, restricted, disposition, filename, mime }) {
      media.assertTenantKey(tenantId, key, "private");
      const e = readTtl(ttlSeconds, restricted);
      const url = await media.presignRead({ tenantId, key, expiresIn: e, contentType: mime, contentDisposition: `${disposition}; filename="${safeName(filename)}"` });
      return { url, expiresInSeconds: e };
    },
    remove: (tenantId, key) => { media.assertTenantKey(tenantId, key, "private"); return media.deleteObject({ tenantId, key }); },
  };
}
