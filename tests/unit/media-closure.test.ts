// Slice 2B.1 unit tests. The database rules are tested against a real PostgreSQL (tests/db-real/module1-media-closure.sql).
// Everything here that touches storage, the CDN, the session or the database client is a CONTROLLED FAKE and is labelled so.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { buildAssetEventHandlers } from "@/lib/modules/site-assets/events";
import type { StoragePort } from "@/lib/modules/site-assets/ports";
import { createMediaProvider } from "@/lib/storage/mediaProvider";
import type { DomainEventRow } from "@/core/events/processor";

vi.mock("server-only", () => ({}));

const T = "60000000-0000-4000-8000-00000000000a";
const OTHER = "60000000-0000-4000-8000-00000000000b";
const U = "00000000-0000-4000-8000-0000000002a2";
const FILE = "11111111-1111-4111-8111-111111111111.jpg";

// ---- route fakes -------------------------------------------------------------------------------------------------------------------------
const presignUpload = vi.fn(async (i: unknown) => ({ ...(i as object), url: "https://s3.example/put", key: "k", method: "PUT", headers: {} }));
const beginUpload = vi.fn(async (_a: unknown, i: { category: string }) => ({ asset_id: "a1", key: `tenants/${T}/private/${FILE}`, upload: { url: "https://s3.example/put", method: "PUT", headers: { "Content-Type": "image/jpeg" } }, i }));
let staff: { ok: true; tenantId: string } | { ok: false; status: 401 | 403 | 404 } = { ok: true, tenantId: T };
vi.mock("@/lib/media/access", () => ({ authorizeMediaStaff: async () => staff }));
vi.mock("@/lib/storage/mediaProvider", async (orig) => ({ ...(await orig<typeof import("@/lib/storage/mediaProvider")>()), getMediaProvider: () => ({ presignUpload }) }));
vi.mock("@/lib/modules/site-assets/runtime", () => ({ createRuntimeAssetService: () => ({ beginUpload }) }));
vi.mock("@/lib/admin/server", () => ({ runAdminAction: async (_p: string, _plugin: unknown, fn: (c: { tenantId: string; userId: string }) => Promise<unknown>) => { try { return { ok: true, data: await fn({ tenantId: T, userId: U }) }; } catch (e) { return { ok: false, error: (e as Error).message }; } } }));
vi.mock("@/modules/admin/credentialRoute", () => ({ sameOrigin: () => true }));
vi.mock("@/lib/hq/server", () => ({ requirePlatformAdminApi: async () => ({ id: U }), requireHqPermissionApi: async () => ({ id: U, role: "super_admin" }) }));

const req = (url: string, body: unknown) => new Request(`https://x.test${url}`, { method: "POST", headers: { "content-type": "application/json", origin: "https://x.test", host: "x.test" }, body: JSON.stringify(body) });

beforeEach(() => { presignUpload.mockClear(); beginUpload.mockClear(); staff = { ok: true, tenantId: T }; });

describe("legacy upload routes (session, storage and database are FAKES)", () => {
  it("/api/media/upload-url refuses to hand out a PUBLIC upload link, and never calls storage", async () => {
    const { POST } = await import("@/app/api/media/upload-url/route");
    const r = await POST(req("/api/media/upload-url", { contentType: "image/jpeg", size: 1000, visibility: "public" }));
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toBe("public_upload_not_allowed");
    expect(presignUpload).not.toHaveBeenCalled();
  });
  it("/api/media/upload-url keeps the private path, with the school taken from the session and not from the body", async () => {
    const { POST } = await import("@/app/api/media/upload-url/route");
    const r = await POST(req("/api/media/upload-url", { contentType: "image/jpeg", size: 1000, visibility: "private", tenantId: OTHER, key: "tenants/x/public/evil.jpg", publicUrl: "https://evil.example/a.jpg" }));
    expect(r.status).toBe(200);
    expect(presignUpload).toHaveBeenCalledTimes(1);
    expect(presignUpload.mock.calls[0]![0]).toEqual({ tenantId: T, visibility: "private", contentType: "image/jpeg", size: 1000 });
  });
  it("/api/media/upload-url refuses an unknown visibility value", async () => {
    const { POST } = await import("@/app/api/media/upload-url/route");
    expect((await POST(req("/api/media/upload-url", { contentType: "image/jpeg", size: 1, visibility: "../public" }))).status).toBe(400);
    expect(presignUpload).not.toHaveBeenCalled();
  });
  it("/api/media/upload-url still requires signed-in staff", async () => {
    staff = { ok: false, status: 403 };
    const { POST } = await import("@/app/api/media/upload-url/route");
    expect((await POST(req("/api/media/upload-url", { contentType: "image/jpeg", size: 1, visibility: "private" }))).status).toBe(403);
  });
  it("/api/admin/site-media registers a PRIVATE gallery asset and ignores client path, visibility and URL", async () => {
    const { POST } = await import("@/app/api/admin/site-media/route");
    const r = await POST(req("/api/admin/site-media", { contentType: "image/png", size: 5000, visibility: "public", key: `tenants/${T}/public/x.png`, publicUrl: "https://evil.example/x.png", tenantId: OTHER }));
    const j = (await r.json()) as { key: string; visibility: string; asset_id: string; url: string };
    expect(r.status).toBe(200);
    expect(j.visibility).toBe("private");
    expect(j.key).toContain("/private/");
    expect(j.asset_id).toBe("a1");
    expect(beginUpload.mock.calls[0]![0]).toEqual({ tenantId: T, userId: U });
    expect(JSON.stringify(beginUpload.mock.calls[0]![1])).not.toMatch(/public|evil|OTHER/);
    expect(presignUpload).not.toHaveBeenCalled();
  });
  it("/api/admin/site-media refuses non-image types", async () => {
    const { POST } = await import("@/app/api/admin/site-media/route");
    expect((await POST(req("/api/admin/site-media", { contentType: "text/html", size: 10 }))).status).toBe(400);
    expect(beginUpload).not.toHaveBeenCalled();
  });
  it("/api/admin/upload-url registers the PDF as a private disclosure document, never in public storage", async () => {
    const { POST } = await import("@/app/api/admin/upload-url/route");
    const r = await POST(req("/api/admin/upload-url", { size: 20000, visibility: "public", tenantId: OTHER }));
    expect(r.status).toBe(200);
    expect(((await r.json()) as { visibility: string }).visibility).toBe("private");
    expect((beginUpload.mock.calls[0]![1] as { category: string }).category).toBe("disclosure_document");
    expect(presignUpload).not.toHaveBeenCalled();
  });
  it("/api/v1/hq/media/upload-url is retired with a documented 410", async () => {
    const { POST } = await import("@/app/api/v1/hq/media/upload-url/route");
    const r = await POST(req("/api/v1/hq/media/upload-url", { tenantId: T, contentType: "image/jpeg", size: 1 }));
    expect(r.status).toBe(410);
    expect(((await r.json()) as { error: string }).error).toBe("public_upload_not_allowed");
    expect(presignUpload).not.toHaveBeenCalled();
    expect(beginUpload).not.toHaveBeenCalled();
  });
});

describe("resolving a client-supplied key (no database is reached for bad keys)", () => {
  it("refuses keys of another school, traversal, double slashes and over-long values", async () => {
    const { resolveAssetByKey } = await import("@/lib/modules/site-assets/legacy-upload");
    for (const k of ["", `tenants/${OTHER}/private/${FILE}`, `tenants/${T}/private/../../${OTHER}/private/${FILE}`, `tenants/${T}//private/${FILE}`, "x".repeat(301), "https://evil.example/a.jpg"]) {
      expect(await resolveAssetByKey(T, k)).toBeNull();
    }
  });
});

describe("event consumers for gallery take-down and legacy securing (storage, cache and CDN are FAKES)", () => {
  const ev = (type: string, payload: Record<string, unknown>): DomainEventRow => ({ id: "e", tenant_id: T, event_type: type, payload, attempts: 0 });
  const PUB = `tenants/${T}/public/${FILE}`;
  function setup(over: { move?: (i: { tenantId: string; publicKey: string }) => Promise<void>; purge?: (k: string) => Promise<void> } = {}) {
    const pages: string[] = []; const order: string[] = [];
    const storage = { moveToPrivate: vi.fn(async (i: { tenantId: string; publicKey: string }) => { order.push(`move:${i.publicKey}`); await over.move?.(i); }) } as unknown as StoragePort;
    const h = buildAssetEventHandlers({ db: { rpc: async () => ({ data: true, error: null }) } as never, storage: () => storage, cache: { invalidate: async (t) => { pages.push(t.pageSlug); } }, tenantSlug: async () => "demo", purgeAsset: async (k) => { order.push(`purge:${k}`); await over.purge?.(k); } });
    return { h, pages, order, storage };
  }
  it("a gallery change refreshes the home page and the gallery page", async () => {
    const { h, pages } = setup();
    await h["website.gallery.changed"]!(ev("website.gallery.changed", { asset_id: "a" }));
    expect(pages).toEqual(["", "gallery"]);
  });
  it("legacy securing moves each public object to private, purges that URL, then refreshes pages", async () => {
    const { h, pages, order } = setup();
    const k2 = `tenants/${T}/public/22222222-2222-4222-8222-222222222222.jpg`;
    await h["website.media.legacy_secure_requested"]!(ev("website.media.legacy_secure_requested", { public_keys: [PUB, k2], media_ids: ["m1", "m2"] }));
    expect(order).toEqual([`move:${PUB}`, `purge:${PUB}`, `move:${k2}`, `purge:${k2}`]);
    expect(pages).toEqual(["", "gallery"]);
  });
  it("a storage failure throws so the event is retried, and no later key is skipped silently", async () => {
    const { h, order } = setup({ move: async () => { throw new Error("storage down"); } });
    await expect(h["website.media.legacy_secure_requested"]!(ev("website.media.legacy_secure_requested", { public_keys: [PUB] }))).rejects.toThrow("storage down");
    expect(order).toEqual([`move:${PUB}`]);
  });
  it("a CDN purge failure throws so the take-down is retried", async () => {
    const { h } = setup({ purge: async () => { throw new Error("cdn purge failed (500)"); } });
    await expect(h["website.media.legacy_secure_requested"]!(ev("website.media.legacy_secure_requested", { public_keys: [PUB] }))).rejects.toThrow("cdn purge failed");
  });
  it("the storage provider moves only within one school's public folder, copies before it deletes, and survives a repeat", async () => {
    const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
    let publicGone = false;
    const s3 = { send: async (c: { constructor: { name: string }; input: Record<string, unknown> }) => {
      sent.push({ name: c.constructor.name, input: c.input });
      if (c.constructor.name === "CopyObjectCommand" && publicGone) { const e = new Error("gone") as Error & { name: string }; e.name = "NoSuchKey"; throw e; }
      if (c.constructor.name === "DeleteObjectCommand") publicGone = true;
      return {};
    } };
    const p = createMediaProvider({ endpoint: "https://s3.example", region: "r", bucket: "b", accessKeyId: "k", secretAccessKey: "s", publicBaseUrl: "https://cdn.example" }, s3 as never);
    await p.moveToPrivate({ tenantId: T, publicKey: PUB });
    expect(sent.map((s) => s.name)).toEqual(["CopyObjectCommand", "DeleteObjectCommand"]);
    expect(sent[0]!.input.Key).toBe(`tenants/${T}/private/${FILE}`);
    expect(sent[1]!.input.Key).toBe(PUB);
    sent.length = 0;
    await p.moveToPrivate({ tenantId: T, publicKey: PUB });   // repeat: the public object is gone, the private copy exists
    expect(sent.map((s) => s.name)).toEqual(["CopyObjectCommand", "HeadObjectCommand", "DeleteObjectCommand"]);
    sent.length = 0;
    for (const k of [`tenants/${OTHER}/public/${FILE}`, `tenants/${T}/private/${FILE}`, `tenants/${T}/public/../../${OTHER}/public/${FILE}`]) await expect(p.moveToPrivate({ tenantId: T, publicKey: k })).rejects.toThrow();
    expect(sent).toHaveLength(0);
  });
});

// ---- source guards ---------------------------------------------------------------------------------------------------------------------------
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === ".next" || n === ".git") continue;
    const p = join(dir, n); const s = statSync(p);
    if (s.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n) && !/\.test\./.test(n)) out.push(p);
  }
  return out;
}
const SRC = ["app", "lib", "modules", "core", "components"].flatMap((d) => { try { return walk(join(process.cwd(), d)); } catch { return []; } });

describe("source guards: there is no second publication path", () => {
  it("no application code writes campus_media directly (only the reviewed database functions do)", () => {
    const bad = SRC.filter((f) => /from\(["']campus_media["']\)\s*\.\s*(insert|update|upsert|delete)/.test(readFileSync(f, "utf8").replace(/\s+/g, " ")));
    expect(bad).toEqual([]);
  });
  it("nothing passes a caller-asserted consent, student flag or public key to the media functions", () => {
    const bad = SRC.filter((f) => /rpc\(\s*["'](school|hq)_(add|update)_media["']\s*,\s*\{[^}]*(p_consent|p_contains_students|p_key)\b/s.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("no route asks the storage provider for a client-chosen or public upload link", () => {
    const hits = SRC.filter((f) => /presignUpload\(/.test(readFileSync(f, "utf8")) && /visibility:\s*(body|b|data|p|parsed)[\w.]*visibility|visibility:\s*["']public["']/.test(readFileSync(f, "utf8")));
    expect(hits.filter((f) => !f.includes("mediaProvider.ts"))).toEqual([]);
  });
  it("the public gallery is read only through the database projection", () => {
    const repo = readFileSync(join(process.cwd(), "lib/site/repository.ts"), "utf8");
    expect(repo).toContain('rpc("site_public_gallery"');
    expect(repo).not.toMatch(/from\("campus_media"\)/);
  });
});
