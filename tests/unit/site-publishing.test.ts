import { describe, it, expect, vi } from "vitest";
import { buildSiteEventHandlers, createPublicCache, withSubmissionReceipt } from "@/lib/modules/site-publishing/events";
import { createRevisionInput, rollbackInput, scheduleInput } from "@/lib/modules/site-publishing/schemas";
import type { DomainEventRow } from "@/core/events/processor";

const ev = (payload: Record<string, unknown>): DomainEventRow => ({ id: "e1", tenant_id: "t1", event_type: "x", payload, attempts: 0 });
const rpcLog = () => { const calls: Array<[string, Record<string, unknown>]> = []; return { calls, db: { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push([fn, args]); return { data: null, error: null }; } } as never }; };

describe("enquiry receipt follows the CRM outcome", () => {
  it("marks delivered after the CRM accepted the lead", async () => {
    const { calls, db } = rpcLog();
    await withSubmissionReceipt(db, async () => undefined)(ev({ submission_id: "s1" }));
    expect(calls).toEqual([["site_enquiry_mark", { p_submission: "s1", p_ok: true, p_error: null, p_lead: null }]]);
  });
  it("marks failed and rethrows so the outbox retries", async () => {
    const { calls, db } = rpcLog();
    await expect(withSubmissionReceipt(db, async () => { throw new Error("crm down"); })(ev({ submission_id: "s1" }))).rejects.toThrow("crm down");
    expect(calls[0]![1]).toMatchObject({ p_ok: false, p_error: "crm down" });
  });
  it("passes older events without a receipt straight through", async () => {
    const { calls, db } = rpcLog();
    await withSubmissionReceipt(db, async () => undefined)(ev({}));
    expect(calls).toHaveLength(0);
  });
});

describe("publication cache invalidation", () => {
  it("revalidates the school's pages and purges exact CDN urls", async () => {
    const paths: string[] = []; const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const cache = createPublicCache({ revalidatePath: (p) => paths.push(p), publicHosts: async () => ["school.example"], cloudflare: { zoneId: "z", token: "tok", fetch: fetchMock as never } });
    const h = buildSiteEventHandlers(cache, async () => "demo");
    await h["website.page.published"]!(ev({ slug: "about" }));
    expect(paths).toEqual(["/sites/demo/about", "/s/demo/about", "/sites/demo/sitemap.xml", "/s/demo/sitemap.xml"]);
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body).files).toEqual(["https://school.example/about", "https://school.example/sitemap.xml"]);
  });
  it("throws when the CDN refuses, so the event is retried and not lost", async () => {
    const cache = createPublicCache({ revalidatePath: () => undefined, publicHosts: async () => ["school.example"], cloudflare: { zoneId: "z", token: "tok", fetch: (async () => new Response("no", { status: 500 })) as never } });
    await expect(buildSiteEventHandlers(cache, async () => "demo")["website.page.expired"]!(ev({ slug: "" }))).rejects.toThrow("cdn purge failed");
  });
  it("does nothing for a school that no longer exists", async () => {
    const paths: string[] = [];
    const cache = createPublicCache({ revalidatePath: (p) => paths.push(p), publicHosts: async () => [] });
    await buildSiteEventHandlers(cache, async () => null)["website.page.unpublished"]!(ev({ slug: "x" }));
    expect(paths).toEqual([]);
  });
});

describe("request schemas", () => {
  const page = "20000000-0000-4000-8000-00000000000a";
  it("accepts a revision and defaults the locale", () => {
    expect(createRevisionInput.parse({ page_id: page, title: " About ", blocks: [{ block_type: "hero", content: { a: 1 } }] })).toMatchObject({ locale: "en", title: "About" });
  });
  it("rejects unknown fields and bad ids", () => {
    expect(() => createRevisionInput.parse({ page_id: "x", title: "a", blocks: [] })).toThrow();
    expect(() => createRevisionInput.parse({ page_id: page, title: "a", blocks: [], tenant_id: "other" })).toThrow();
  });
  it("needs a real reason to roll back and ISO times to schedule", () => {
    expect(() => rollbackInput.parse({ to_revision_id: page, reason: "no" })).toThrow();
    expect(() => scheduleInput.parse({ publish_at: "tomorrow" })).toThrow();
  });
});
