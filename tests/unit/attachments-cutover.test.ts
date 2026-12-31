// Final batch 1 unit tests. Database rules are tested on real PostgreSQL (tests/db-real/module1-attachments-cutover.sql).
// Storage, CDN, cache and the database client are CONTROLLED FAKES here and are labelled so.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { collectAttachmentKeys, selectPublicNotices, type AnnouncementRow } from "@/lib/public-site/data";
import { buildAssetEventHandlers } from "@/lib/modules/site-assets/events";
import { createLegacyCutoverService } from "@/lib/modules/site-assets/legacy";
import type { StoragePort } from "@/lib/modules/site-assets/ports";
import type { DomainEventRow } from "@/core/events/processor";

const TA = "60000000-0000-4000-8000-00000000000a";
const TB = "60000000-0000-4000-8000-00000000000b";
const NOW = new Date("2026-12-07T06:00:00Z");
const F1 = "11111111-1111-4111-8111-111111111111.pdf";
const row = (att: unknown): AnnouncementRow => ({ id: "n1", title: "t", body: "b", category: "general", status: "published", audience_roles: ["public"], publish_at: "2026-12-01T00:00:00Z", expires_at: null, priority: "normal", is_pinned: false, attachments_json: att } as AnnouncementRow);
const BASE = "https://media.example.test";

describe("public announcement attachments resolve only through the registry", () => {
  const good = `tenants/${TA}/public/${F1}`;
  it("with no registry answer, no attachment link is produced at all", () => {
    const [n] = selectPublicNotices([row([{ name: "x", storage_key: good }])], NOW, 6, { tenantId: TA, publicStorageBaseUrl: BASE });
    expect(n!.attachments).toEqual([]);
  });
  it("an empty registry answer produces no links, even for a well-formed same-school key", () => {
    const [n] = selectPublicNotices([row([{ name: "x", storage_key: good }])], NOW, 6, { tenantId: TA, publicStorageBaseUrl: BASE, allowedAttachmentKeys: new Set() });
    expect(n!.attachments).toEqual([]);
  });
  it("only registry-confirmed keys become links; unregistered public-folder files do not", () => {
    const other = `tenants/${TA}/public/22222222-2222-4222-8222-222222222222.pdf`;
    const [n] = selectPublicNotices([row([{ name: "ok", storage_key: good }, { name: "unregistered", storage_key: other }])], NOW, 6, { tenantId: TA, publicStorageBaseUrl: BASE, allowedAttachmentKeys: new Set([good]) });
    expect(n!.attachments).toEqual([{ name: "ok", href: `${BASE}/${good}` }]);
  });
  it("a key the registry confirmed for another school never becomes a link here", () => {
    const foreign = `tenants/${TB}/public/${F1}`;
    const [n] = selectPublicNotices([row([{ name: "f", storage_key: foreign }])], NOW, 6, { tenantId: TA, publicStorageBaseUrl: BASE, allowedAttachmentKeys: new Set([foreign]) });
    expect(n!.attachments).toEqual([]);
  });
  it("traversal, private-folder, double-slash and backslash keys are rejected even if listed as allowed", () => {
    const bad = [`tenants/${TA}/public/../private/${F1}`, `tenants/${TA}/private/${F1}`, `tenants/${TA}/public//${F1}`, `tenants/${TA}/public/a\\b.pdf`];
    const [n] = selectPublicNotices([row(bad.map((k) => ({ name: "b", storage_key: k })))], NOW, 6, { tenantId: TA, publicStorageBaseUrl: BASE, allowedAttachmentKeys: new Set(bad) });
    expect(n!.attachments).toEqual([]);
  });
  it("collectAttachmentKeys passes only plausible same-school keys to the registry, de-duplicated and capped", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ name: "n", storage_key: `tenants/${TA}/public/${String(i).padStart(8, "0")}-1111-4111-8111-111111111111.pdf` }));
    const keys = collectAttachmentKeys([row([...many, { name: "dup", storage_key: many[0]!.storage_key }, { name: "x", storage_key: `tenants/${TB}/public/${F1}` }, { name: "y", storage_key: 5 }, null])], TA);
    expect(keys.length).toBe(50);
    expect(new Set(keys).size).toBe(50);
    expect(keys.every((k) => k.startsWith(`tenants/${TA}/public/`))).toBe(true);
    expect(collectAttachmentKeys([row("nope")], TA)).toEqual([]);
  });
  it("the page loader asks the registry and fails closed when it cannot", () => {
    const src = readFileSync("lib/public-site/load.ts", "utf8");
    expect(src).toContain('rpc("site_public_attachments"');
    expect(src).toMatch(/let allowedAttachmentKeys = new Set<string>\(\)/);
    expect(src).toMatch(/if \(!reg\.error\)/);
  });
});

describe("withdrawal and cutover event consumers (storage, cache and CDN are FAKES)", () => {
  const ev = (type: string, payload: Record<string, unknown>): DomainEventRow => ({ id: "e", tenant_id: TA, event_type: type, payload, attempts: 0 });
  const K1 = `tenants/${TA}/public/legacy-1.pdf`, K2 = `tenants/${TA}/public/legacy-2.jpg`;
  function setup(o: { exists?: (k: string) => boolean; move?: (k: string) => Promise<void> } = {}) {
    const pages: string[] = [], rpcs: Array<[string, Record<string, unknown>]> = [], log: string[] = [];
    const storage = {
      moveToPrivate: vi.fn(async (i: { publicKey: string }) => { log.push(`move:${i.publicKey}`); await o.move?.(i.publicKey); }),
      publicObjectExists: vi.fn(async (i: { publicKey: string }) => o.exists?.(i.publicKey) ?? false),
      restoreToPublic: vi.fn(async (i: { publicKey: string }) => { log.push(`restore:${i.publicKey}`); }),
      remove: vi.fn(async () => undefined),
    } as unknown as StoragePort;
    const h = buildAssetEventHandlers({ db: { rpc: async (fn: string, a: Record<string, unknown>) => { rpcs.push([fn, a]); return { data: "verified", error: null }; } } as never, storage: () => storage, cache: { invalidate: async (t) => { pages.push(t.pageSlug); } }, tenantSlug: async () => "demo", purgeAsset: async (k) => { log.push(`purge:${k}`); } });
    return { h, pages, rpcs, log, storage };
  }
  it("withdrawing an asset always refreshes the home page (where notices live), plus the pages that used it", async () => {
    const { h, pages } = setup();
    await h["website.asset.withdrawn"]!(ev("website.asset.withdrawn", { public_key: K1, slugs: ["about"] }));
    expect(pages).toEqual(["", "about"]);
  });
  it("withdrawing an asset used nowhere still refreshes the home page and purges the CDN copy", async () => {
    const { h, pages, log } = setup();
    await h["website.asset.withdrawn"]!(ev("website.asset.withdrawn", { public_key: K1, slugs: [] }));
    expect(pages).toEqual([""]);
    expect(log).toContain(`purge:${K1}`);
  });
  it("cutover moves, purges and verifies each object, then reports an empty failure list", async () => {
    const { h, rpcs, log, pages } = setup();
    await h["website.legacy.cutover_requested"]!(ev("website.legacy.cutover_requested", { run_id: "run1", public_keys: [K1, K2] }));
    expect(log).toEqual([`move:${K1}`, `purge:${K1}`, `move:${K2}`, `purge:${K2}`]);
    expect(rpcs.at(-1)).toEqual(["site_legacy_cutover_complete", { p_tenant: TA, p_run: "run1", p_failed: [] }]);
    expect(pages).toEqual(["", "gallery"]);
  });
  it("an object that is still public after the move is reported and the event fails (so it is retried)", async () => {
    const { h, rpcs } = setup({ exists: (k) => k === K2 });
    await expect(h["website.legacy.cutover_requested"]!(ev("website.legacy.cutover_requested", { run_id: "run1", public_keys: [K1, K2] }))).rejects.toThrow("1 object(s) are still public");
    expect(rpcs.at(-1)![1]).toEqual({ p_tenant: TA, p_run: "run1", p_failed: [K2] });
  });
  it("a storage error on one object does not stop the others, and is reported as failed", async () => {
    const { h, rpcs, log } = setup({ move: async (k) => { if (k === K1) throw new Error("down"); } });
    await expect(h["website.legacy.cutover_requested"]!(ev("website.legacy.cutover_requested", { run_id: "r", public_keys: [K1, K2] }))).rejects.toThrow();
    expect(log).toContain(`move:${K2}`);
    expect(rpcs.at(-1)![1]).toMatchObject({ p_failed: [K1] });
  });
  it("an incomplete cutover event fails loudly", async () => {
    const { h } = setup();
    await expect(h["website.legacy.cutover_requested"]!(ev("website.legacy.cutover_requested", { public_keys: [K1] }))).rejects.toThrow("incomplete");
  });
  it("rollback restores the bytes and purges the CDN, and touches no database function", async () => {
    const { h, rpcs, log } = setup();
    await h["website.legacy.rollback_requested"]!(ev("website.legacy.rollback_requested", { run_id: "r", public_keys: [K1] }));
    expect(log).toEqual([`restore:${K1}`, `purge:${K1}`]);
    expect(rpcs).toEqual([]);
  });
});

describe("cutover service and routes carry the session school and actor only", () => {
  it("every step passes the actor and school from the session and calls a principal-only database function", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const svc = createLegacyCutoverService({ rpc: async (fn: string, a: Record<string, unknown>) => { calls.push([fn, a]); return { data: null, error: null }; } } as never);
    const who = { tenantId: TA, userId: "u1" };
    await svc.inventory(who); await svc.status(who); await svc.plan(who); await svc.execute(who, "r"); await svc.cancel(who, "r"); await svc.rollback(who, "r", "why", true);
    expect(calls.map((c) => c[0])).toEqual(["site_legacy_cutover_inventory", "site_legacy_cutover_status", "site_legacy_cutover_plan", "site_legacy_cutover_execute", "site_legacy_cutover_cancel", "site_legacy_cutover_rollback"]);
    expect(calls.every((c) => c[1].p_actor === "u1" && c[1].p_tenant === TA)).toBe(true);
    expect(calls.at(-1)![1]).toMatchObject({ p_reason: "why", p_acknowledge_exposure: true });
  });
  it("the routes take no school or key from the request", () => {
    for (const f of ["app/api/v1/site/legacy-cutover/route.ts", "app/api/v1/site/legacy-cutover/[id]/[action]/route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain('"console:website.manage"');
      expect(src).not.toMatch(/tenant_?[iI]d\s*[:=]\s*(body|req|params)/);
    }
  });
  it("rollback needs an explicit acknowledgement in the request body", () => {
    expect(readFileSync("app/api/v1/site/legacy-cutover/[id]/[action]/route.ts", "utf8")).toContain("body.acknowledge_exposure === true");
  });
});
