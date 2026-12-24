import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { derivedIdempotencyKey, receiveSubmission } from "@/lib/modules/site-forms/intake";
import { publicSubmission, saveFormInput, campaignInput, reportRange } from "@/lib/modules/site-forms/schemas";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";

const T = "63000000-0000-0000-0000-00000000000a";
const sub = publicSubmission.parse({ fields: { parent_name: "Asha", phone: "9876543210", child_name: "Ravi", class_applying: "1" }, consents: [{ kind: "data_processing", granted: true }] });
const fakeDb = (result: { data?: unknown; error?: { code?: string; message?: string } | null }) => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  return { calls, db: { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: result.data ?? null, error: result.error ?? null }; } } as never };
};

describe("public submission input", () => {
  it("rejects unknown keys and bad attribution", () => {
    expect(publicSubmission.safeParse({ fields: {}, tenant_id: T }).success).toBe(false);
    expect(publicSubmission.safeParse({ fields: {}, attribution: { landing_page: "../etc" } }).success).toBe(false);
    expect(publicSubmission.safeParse({ fields: {}, attribution: { click_id_kind: "random" } }).success).toBe(false);
    expect(publicSubmission.safeParse({ fields: { a: 5 } }).success).toBe(false);
  });
  it("defaults consents, utm and attribution", () => {
    const p = publicSubmission.parse({ fields: {} });
    expect(p.consents).toEqual([]); expect(p.utm).toEqual({}); expect(p.attribution).toEqual({});
  });
});

describe("form authoring input", () => {
  const ok = { form_key: "open_day", name: "Open day", purpose: "admission_enquiry", fields: [{ key: "phone", label: "Mobile", type: "phone", required: true }],
    consents: [{ kind: "data_processing", required: true, text: "I agree that the school may contact me about this enquiry." }] };
  it("accepts a well-formed form and refuses odd ones", () => {
    expect(saveFormInput.safeParse(ok).success).toBe(true);
    expect(saveFormInput.safeParse({ ...ok, form_key: "Open Day" }).success).toBe(false);
    expect(saveFormInput.safeParse({ ...ok, fields: [{ key: "x", label: "X", type: "script" }] }).success).toBe(false);
    expect(saveFormInput.safeParse({ ...ok, consents: [{ kind: "data_processing", required: true, text: "short" }] }).success).toBe(false);
    expect(saveFormInput.safeParse({ ...ok, tenant_id: T }).success).toBe(false);
  });
  it("validates campaigns and report ranges", () => {
    expect(campaignInput.parse({ key: "Winter-Open-Day", name: "Winter" }).channel).toBe("other");
    expect(campaignInput.safeParse({ key: "bad key", name: "x" }).success).toBe(false);
    expect(reportRange.safeParse({ from: "2027-01-01", to: "2027-01-31" }).success).toBe(true);
    expect(reportRange.safeParse({ from: "yesterday", to: "today" }).success).toBe(false);
  });
});

describe("idempotency key", () => {
  it("is stable for the same answers regardless of key order, and differs by school, form, answers and day", () => {
    const a = derivedIdempotencyKey(T, "f", { a: "1", b: "2" }, "2027-01-01");
    expect(derivedIdempotencyKey(T, "f", { b: "2", a: "1" }, "2027-01-01")).toBe(a);
    expect(derivedIdempotencyKey(T, "g", { a: "1", b: "2" }, "2027-01-01")).not.toBe(a);
    expect(derivedIdempotencyKey("63000000-0000-0000-0000-00000000000b", "f", { a: "1", b: "2" }, "2027-01-01")).not.toBe(a);
    expect(derivedIdempotencyKey(T, "f", { a: "1", b: "3" }, "2027-01-01")).not.toBe(a);
    expect(derivedIdempotencyKey(T, "f", { a: "1", b: "2" }, "2027-01-02")).not.toBe(a);
    expect(a).toHaveLength(40);
  });
});

describe("receiveSubmission", () => {
  const base = { tenantId: T, formKey: "open_day", idempotencyKey: "idem-0001-abcd", submission: sub, referrerHost: "example.org", ipHash: "h" };
  it("sends the school, key and trap flag to the single database function", async () => {
    const { db, calls } = fakeDb({ data: { submission_id: "s1", status: "queued", replayed: false } });
    const out = await receiveSubmission(db, { ...base, submission: { ...sub, website: "spam" } });
    expect(out).toEqual({ kind: "accepted", submissionId: "s1", replayed: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.fn).toBe("site_form_receive");
    expect(calls[0]!.args).toMatchObject({ p_tenant: T, p_form_key: "open_day", p_idem: "idem-0001-abcd", p_trap: true, p_ip_hash: "h" });
  });
  it("reports replays, rejections and error classes", async () => {
    expect(await receiveSubmission(fakeDb({ data: { submission_id: "s1", status: "queued", replayed: true } }).db, base)).toMatchObject({ kind: "accepted", replayed: true });
    expect(await receiveSubmission(fakeDb({ data: { status: "rejected", reason: "trap", submission_id: "s2" } }).db, base)).toEqual({ kind: "rejected", reason: "trap" });
    expect(await receiveSubmission(fakeDb({ error: { code: "22023", message: "field phone is required" } }).db, base)).toEqual({ kind: "invalid", message: "field phone is required" });
    expect(await receiveSubmission(fakeDb({ error: { code: "22023", message: "consent_required: data_processing" } }).db, base)).toMatchObject({ kind: "invalid", message: expect.stringContaining("required consent") });
    expect(await receiveSubmission(fakeDb({ error: { code: "P0404", message: "x" } }).db, base)).toEqual({ kind: "not_found" });
    expect(await receiveSubmission(fakeDb({ error: { code: "XX000", message: "boom" } }).db, base)).toEqual({ kind: "unavailable" });
    expect(await receiveSubmission(fakeDb({ data: null }).db, base)).toEqual({ kind: "unavailable" });
  });
});

describe("staff service", () => {
  it("passes the actor and school to every call, and the maintenance run reconciles then purges", async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: fn === "site_enquiry_reconcile" ? { failed: 1, delivered: 2 } : fn === "site_form_data_purge" ? 3 : null, error: null }; } };
    const svc = createSiteFormsService(db as never);
    await svc.report({ tenantId: T, userId: "u1" }, "2027-01-01", "2027-01-31");
    expect(calls[0]).toEqual({ fn: "site_attribution_report", args: { p_actor: "u1", p_tenant: T, p_from: "2027-01-01", p_to: "2027-01-31" } });
    expect(await svc.runMaintenance()).toEqual({ failed: 1, delivered: 2, purged: 3 });
  });
});

describe("no public path bypasses the durable receipt", () => {
  it("no route emits the admission event directly", () => {
    for (const f of ["app/api/public/[tenantSlug]/enquiry/route.ts", "app/api/public/[tenantSlug]/forms/[formKey]/route.ts", "app/api/enquiry/route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/emit_domain_event/);
      expect(src, f).toMatch(/receiveSubmission|site_enquiry_receive/);
    }
  });
  it("public form routes never read the school from the body", () => {
    const src = readFileSync("app/api/public/[tenantSlug]/forms/[formKey]/route.ts", "utf8");
    expect(src).toMatch(/findServablePublicTenant\(tenantSlug/);
    expect(src).not.toMatch(/tenant_id|tenantId:\s*parsed/);
  });
});
