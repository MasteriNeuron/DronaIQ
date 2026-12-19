// Unit tests for slice 2B. Storage, the malware scanner and the consent source are CONTROLLED FAKES here (labelled as such);
// the database rules they call are tested against a real PostgreSQL in tests/db-real/module1-assets.sql.
import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { AssetPolicyError, checkDimensions, extensionOf, imageSize, normaliseFilename, sniffMime, validateUploadRequest } from "@/lib/modules/site-assets/policy";
import { createSiteAssetService } from "@/lib/modules/site-assets/service";
import { buildAssetEventHandlers } from "@/lib/modules/site-assets/events";
import { pendingScanner, unavailableConsent, type ConsentPort, type ScannerPort, type StoragePort } from "@/lib/modules/site-assets/ports";
import { createMediaProvider } from "@/lib/storage/mediaProvider";
import type { DomainEventRow } from "@/core/events/processor";

const T = "60000000-0000-4000-8000-00000000000a";
const U = "00000000-0000-4000-8000-0000000002a2";
const ID = "70000000-0000-4000-8000-000000000001";
const KEY = `tenants/${T}/private/11111111-1111-4111-8111-111111111111.jpg`;

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
function png(w: number, h: number) { const b = new Uint8Array(40); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); const dv = new DataView(b.buffer); dv.setUint32(16, w); dv.setUint32(20, h); return b; }
function jpeg(w: number, h: number) { const b = new Uint8Array(30); b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 8]); const dv = new DataView(b.buffer); dv.setUint16(13, h); dv.setUint16(15, w); return b; }
function webpX(w: number, h: number) { const b = new Uint8Array(40); b.set(ascii("RIFF"), 0); b.set(ascii("WEBP"), 8); b.set(ascii("VP8X"), 12); const x = w - 1, y = h - 1; b.set([x & 255, (x >> 8) & 255, (x >> 16) & 255, y & 255, (y >> 8) & 255, (y >> 16) & 255], 24); return b; }

describe("file policy", () => {
  it("recognises real files by their first bytes", () => {
    expect(sniffMime(png(10, 10))).toBe("image/png");
    expect(sniffMime(jpeg(10, 10))).toBe("image/jpeg");
    expect(sniffMime(webpX(10, 10))).toBe("image/webp");
    expect(sniffMime(Uint8Array.from([...ascii("%PDF-1.7"), 0]))).toBe("application/pdf");
    expect(sniffMime(Uint8Array.from([0, 0, 0, 0x18, ...ascii("ftypisom"), 0, 0]))).toBe("video/mp4");
    expect(sniffMime(Uint8Array.from([0, 0, 0, 0x18, ...ascii("ftypavif"), 0, 0]))).toBe("image/avif");
  });
  it.each([["html", ascii("<html><script>")], ["svg", ascii("<svg xmlns")], ["exe", [0x4d, 0x5a, 0x90, 0]], ["php", ascii("<?php echo 1;")], ["empty", []], ["zip", [0x50, 0x4b, 3, 4]]])("refuses %s content", (_n, b) => expect(sniffMime(Uint8Array.from(b))).toBeNull());
  it("reads sizes from headers without decoding", () => {
    expect(imageSize(png(800, 600), "image/png")).toEqual({ width: 800, height: 600 });
    expect(imageSize(jpeg(1024, 768), "image/jpeg")).toEqual({ width: 1024, height: 768 });
    expect(imageSize(webpX(640, 480), "image/webp")).toEqual({ width: 640, height: 480 });
  });
  it("refuses decompression bombs and unreadable images", () => {
    expect(() => checkDimensions({ width: 30000, height: 10 }, true)).toThrow(AssetPolicyError);
    expect(() => checkDimensions({ width: 15000, height: 15000 }, true)).toThrow(AssetPolicyError);
    expect(() => checkDimensions(null, true)).toThrow(AssetPolicyError);
    expect(() => checkDimensions({ width: 4000, height: 3000 }, true)).not.toThrow();
    expect(() => checkDimensions(null, false)).not.toThrow();
  });
  it("normalises hostile file names", () => {
    expect(normaliseFilename("../../Évil Name (1).JPG")).toBe("evil-name-1.jpg");
    expect(normaliseFilename("..\\..\\windows\\system32\\x.png")).toBe("x.png");
    expect(normaliseFilename("")).toBe("file");
    expect(normaliseFilename("a".repeat(500) + ".jpg").length).toBeLessThanOrEqual(80);
    expect(extensionOf("photo.JPEG")).toBe("jpeg");
  });
  it("validates requests: type, size, extension agreement, executable names", () => {
    const ok = { category: "gallery", mime: "image/jpeg", size: 1000, filename: "a.jpg" };
    expect(validateUploadRequest(ok).mime).toBe("image/jpeg");
    expect(validateUploadRequest({ ...ok, filename: "a.jpeg" }).safeName).toBe("a.jpeg");
    for (const bad of [{ mime: "image/svg+xml" }, { mime: "text/html" }, { mime: "application/x-msdownload" }, { size: 0 }, { size: 9 * 1024 * 1024 }, { filename: "a.png" }, { filename: "a.php.jpg" }, { filename: "shell.exe.jpg" }, { filename: "x.html.jpg" }, { filename: "a\u0000.jpg" }, { filename: "a.jpg.svg" }, { category: "nonsense" }])
      expect(() => validateUploadRequest({ ...ok, ...bad }), JSON.stringify(bad)).toThrow(AssetPolicyError);
  });
});

function fakes(over: { head?: () => Promise<{ size: number }>; read?: Uint8Array; scanner?: ScannerPort; consent?: ConsentPort; row?: Record<string, unknown> } = {}) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const row = { id: ID, category: "gallery", storage_key: KEY, mime_type: "image/png", declared_size: 40, contains_students: false, processing_status: "uploading", ...over.row };
  const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push([fn, args]); if (fn === "site_asset_get") return { data: row, error: null }; if (fn === "site_asset_complete") return { data: { status: args.p_ok ? "verified" : "failed", duplicate_of: null }, error: null }; if (fn === "site_asset_register") return { data: ID, error: null }; return { data: null, error: null }; } };
  const storage: StoragePort = {
    moveToPrivate: vi.fn(async () => undefined), restoreToPublic: vi.fn(async () => undefined), publicObjectExists: vi.fn(async () => false),
    presignPrivateUpload: vi.fn(async (i) => ({ key: KEY, url: "https://s3.example/put", method: "PUT" as const, headers: { "Content-Type": i.mime } })),
    head: over.head ?? (async () => ({ size: 40 })), read: async () => over.read ?? png(800, 600),
    copyToPublic: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), presignRead: async () => "https://s3.example/get",
  };
  const svc = createSiteAssetService({ db: db as never, storage, scanner: over.scanner ?? pendingScanner, consent: over.consent ?? unavailableConsent });
  return { svc, calls, storage };
}
const who = { tenantId: T, userId: U };
const find = (calls: Array<[string, Record<string, unknown>]>, fn: string) => calls.filter(([f]) => f === fn);

describe("upload flow (fake storage, scanner and consent source)", () => {
  it("beginUpload registers a private object and returns a short-lived link", async () => {
    const { svc, calls, storage } = fakes();
    const r = await svc.beginUpload(who, { category: "gallery", filename: "Lab.png", mime: "image/png", size: 40 });
    expect(r.upload.method).toBe("PUT");
    expect(storage.presignPrivateUpload).toHaveBeenCalledWith({ tenantId: T, mime: "image/png", size: 40 });
    expect(find(calls, "site_asset_register")[0]![1]).toMatchObject({ p_storage_key: KEY, p_mime: "image/png" });
  });
  it.each([
    ["wrong mime", { mime: "image/svg+xml", filename: "a.svg" }], ["oversized", { size: 50 * 1024 * 1024 }], ["bad extension", { filename: "a.exe" }],
    ["path traversal name", { filename: "../../etc/passwd.png" }], ["double extension", { filename: "a.php.png" }],
  ])("beginUpload refuses %s before touching storage or the database", async (_n, over) => {
    const { svc, calls, storage } = fakes();
    await expect(svc.beginUpload(who, { category: "gallery", filename: "a.png", mime: "image/png", size: 40, ...over })).rejects.toMatchObject({ status: 400 });
    expect(storage.presignPrivateUpload).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
  it("completeUpload verifies size, real type and size in pixels, then records the content hash", async () => {
    const body = png(800, 600);
    const { svc, calls } = fakes({ read: body });
    const out = await svc.completeUpload(who, ID);
    expect(out.status).toBe("verified");
    expect(find(calls, "site_asset_complete")[0]![1]).toMatchObject({ p_ok: true, p_size: 40, p_sha256: createHash("sha256").update(body).digest("hex"), p_width: 800, p_height: 600 });
  });
  it("a file whose content is not what it claims fails verification", async () => {
    const { svc, calls } = fakes({ read: Uint8Array.from(ascii("<html><script>alert(1)</script>")) });
    expect((await svc.completeUpload(who, ID)).status).toBe("failed");
    expect(find(calls, "site_asset_complete")[0]![1]).toMatchObject({ p_ok: false });
  });
  it("a size different from the declared one fails; a missing object (storage failure) fails without crashing", async () => {
    expect((await fakes({ head: async () => ({ size: 41 }) }).svc.completeUpload(who, ID)).status).toBe("failed");
    expect((await fakes({ head: async () => { throw new Error("NoSuchKey"); } }).svc.completeUpload(who, ID)).status).toBe("failed");
  });
  it("an image with absurd dimensions fails verification", async () => {
    expect((await fakes({ read: png(30000, 30000), row: { declared_size: 40 } }).svc.completeUpload(who, ID)).status).toBe("failed");
  });
  it("scanning that never ran is never reported as clean", async () => {
    const { svc, calls } = fakes();
    await svc.completeUpload(who, ID);
    expect(find(calls, "site_asset_set_scan")).toHaveLength(0);                    // pending: nothing recorded as clean
    const inf = fakes({ scanner: { scan: async () => "infected" } });
    await inf.svc.completeUpload(who, ID);
    expect(find(inf.calls, "site_asset_set_scan")[0]![1]).toMatchObject({ p_status: "infected" });
    const err = fakes({ scanner: { scan: async () => { throw new Error("scanner down"); } } });
    await err.svc.completeUpload(who, ID);
    expect(find(err.calls, "site_asset_set_scan")[0]![1]).toMatchObject({ p_status: "error" });
  });
  it("completion of an already processed asset does nothing (repeatable)", async () => {
    const { svc, calls } = fakes({ row: { processing_status: "verified" } });
    expect((await svc.completeUpload(who, ID)).status).toBe("verified");
    expect(find(calls, "site_asset_complete")).toHaveLength(0);
  });
  it("media with students: an unavailable consent source is recorded as such; publication stays blocked by the database", async () => {
    const { svc, calls } = fakes({ row: { contains_students: true } });
    await svc.completeUpload(who, ID);
    expect(find(calls, "site_asset_set_consent").at(-1)![1]).toMatchObject({ p_state: "source_unavailable", p_consent_ref: null });
  });
  it("approve asks the consent owner again right before approving, and a consent source that throws fails closed", async () => {
    const ok = fakes({ row: { contains_students: true }, consent: { check: async () => ({ state: "verified" as const, ref: "consent-1" }) } });
    await ok.svc.approve(who, ID);
    expect(find(ok.calls, "site_asset_set_consent")[0]![1]).toMatchObject({ p_state: "verified", p_consent_ref: "consent-1" });
    expect(ok.calls.map(([f]) => f).indexOf("site_asset_approve")).toBeGreaterThan(ok.calls.map(([f]) => f).indexOf("site_asset_set_consent"));
    const bad = fakes({ row: { contains_students: true }, consent: { check: async () => { throw new Error("module 4 down"); } } });
    await bad.svc.approve(who, ID);
    expect(find(bad.calls, "site_asset_set_consent")[0]![1]).toMatchObject({ p_state: "source_unavailable" });
  });
  it("private originals are readable only through a short link", async () => {
    expect(await fakes().svc.readLink(who, ID)).toEqual({ url: "https://s3.example/get", expires_in: 300 });
  });
});

describe("event consumers (fake storage and cache)", () => {
  const ev = (type: string, payload: Record<string, unknown>): DomainEventRow => ({ id: "e", tenant_id: T, event_type: type, payload, attempts: 0 });
  const PUB = `tenants/${T}/public/11111111-1111-4111-8111-111111111111.jpg`;
  function setup(over: { copy?: () => Promise<void>; purge?: (k: string) => Promise<void> } = {}) {
    const calls: string[] = []; const pages: string[] = [];
    const storage = { copyToPublic: vi.fn(over.copy ?? (async () => undefined)), remove: vi.fn(async () => undefined) } as unknown as StoragePort;
    const db = { rpc: async (fn: string) => { calls.push(fn); return { data: true, error: null }; } };
    const h = buildAssetEventHandlers({ db: db as never, storage: () => storage, cache: { invalidate: async (t) => { pages.push(t.pageSlug); } }, tenantSlug: async () => "demo", purgeAsset: over.purge });
    return { h, calls, pages, storage };
  }
  it("approval copies the object to the public folder and only then marks it ready", async () => {
    const { h, calls, storage } = setup();
    await h["website.asset.publish_requested"]!(ev("website.asset.publish_requested", { asset_id: ID, storage_key: KEY, public_key: PUB, mime_type: "image/jpeg" }));
    expect(storage.copyToPublic).toHaveBeenCalledWith({ tenantId: T, privateKey: KEY, publicKey: PUB, mime: "image/jpeg" });
    expect(calls).toEqual(["site_asset_mark_public_ready"]);
  });
  it("a failed copy throws (so the event is retried) and the asset is NOT marked ready", async () => {
    const { h, calls } = setup({ copy: async () => { throw new Error("b2 down"); } });
    await expect(h["website.asset.publish_requested"]!(ev("website.asset.publish_requested", { asset_id: ID, storage_key: KEY, public_key: PUB, mime_type: "image/jpeg" }))).rejects.toThrow("b2 down");
    expect(calls).toEqual([]);
  });
  it("an incomplete event is refused", async () => {
    await expect(setup().h["website.asset.publish_requested"]!(ev("x", { asset_id: ID }))).rejects.toThrow();
  });
  it("withdrawal deletes the public copy, purges that one URL and refreshes only the pages that used it", async () => {
    const purged: string[] = []; const { h, pages, storage } = setup({ purge: async (k) => { purged.push(k); } });
    await h["website.asset.withdrawn"]!(ev("website.asset.withdrawn", { asset_id: ID, public_key: PUB, slugs: ["campus", ""] }));
    expect(storage.remove).toHaveBeenCalledWith({ tenantId: T, key: PUB });
    expect(purged).toEqual([PUB]);
    expect(pages).toEqual(["", "campus"]);
  });
  it("a CDN failure on withdrawal throws, so the take-down is retried", async () => {
    const { h } = setup({ purge: async () => { throw new Error("cdn purge failed (500)"); } });
    await expect(h["website.asset.withdrawn"]!(ev("website.asset.withdrawn", { public_key: PUB, slugs: [] }))).rejects.toThrow("cdn purge failed");
  });
  it("withdrawal and purge are repeatable and tolerate an asset that was never public", async () => {
    const { h, storage } = setup();
    await h["website.asset.withdrawn"]!(ev("website.asset.withdrawn", { asset_id: ID, public_key: null, slugs: [] }));
    expect(storage.remove).not.toHaveBeenCalled();
    await h["website.asset.purge_requested"]!(ev("website.asset.purge_requested", { storage_key: KEY, public_key: PUB }));
    await h["website.asset.purge_requested"]!(ev("website.asset.purge_requested", { storage_key: KEY, public_key: PUB }));
    expect(storage.remove).toHaveBeenCalledTimes(4);
  });
});

describe("storage provider guards (S3 client mocked)", () => {
  const sent: unknown[] = [];
  const s3 = { send: async (c: unknown) => { sent.push(c); return { ContentLength: 7, ContentType: "image/png", Body: { transformToByteArray: async () => Uint8Array.from([1, 2, 3]) } }; } };
  const p = createMediaProvider({ endpoint: "https://s3.example", region: "r", bucket: "b", accessKeyId: "k", secretAccessKey: "s", publicBaseUrl: "https://cdn.example" }, s3 as never);
  const other = "60000000-0000-4000-8000-00000000000b";
  it("copies only private -> public of the same tenant and file", async () => {
    await p.copyToPublic({ tenantId: T, privateKey: KEY, publicKey: KEY.replace("/private/", "/public/"), contentType: "image/jpeg" });
    expect(sent).toHaveLength(1);
    await expect(p.copyToPublic({ tenantId: T, privateKey: KEY, publicKey: `tenants/${other}/public/11111111-1111-4111-8111-111111111111.jpg`, contentType: "image/jpeg" })).rejects.toThrow();
    await expect(p.copyToPublic({ tenantId: T, privateKey: KEY, publicKey: `tenants/${T}/public/22222222-2222-4222-8222-222222222222.jpg`, contentType: "image/jpeg" })).rejects.toThrow("file names must match");
    await expect(p.copyToPublic({ tenantId: T, privateKey: KEY.replace("/private/", "/public/"), publicKey: KEY.replace("/private/", "/public/"), contentType: "image/jpeg" })).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });
  it("refuses keys outside the tenant, traversal and backslashes for every operation", async () => {
    for (const key of [`tenants/${other}/private/x.jpg`, `tenants/${T}/private/../../${other}/private/x.jpg`, `tenants/${T}/private//x.jpg`, `tenants/${T}\\private/x.jpg`, "../x.jpg"]) {
      await expect(p.headObject({ tenantId: T, key })).rejects.toThrow();
      await expect(p.readObject({ tenantId: T, key, maxBytes: 10 })).rejects.toThrow();
      await expect(p.deleteObject({ tenantId: T, key })).rejects.toThrow();
    }
  });
  it("reads a bounded range and reports size", async () => {
    expect(await p.headObject({ tenantId: T, key: KEY })).toEqual({ size: 7, contentType: "image/png" });
    expect(await p.readObject({ tenantId: T, key: KEY, maxBytes: 100 })).toEqual(Uint8Array.from([1, 2, 3]));
  });
  it("a public URL exists only for the public folder", () => {
    expect(() => p.publicUrl(T, KEY)).toThrow();
    expect(p.publicUrl(T, KEY.replace("/private/", "/public/"))).toBe(`https://cdn.example/${KEY.replace("/private/", "/public/")}`);
  });
});
