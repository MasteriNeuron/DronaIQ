import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createStudentSupportService } from "@/lib/modules/student-support/service";
vi.mock("server-only", () => ({}));

/** The student support and safeguarding service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity, the refusal mapping and route guards, not database rules (those are in tests/db). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { db, calls, svc: createStudentSupportService(db) };
}
const concern = { body: "Synthetic concern", idempotency_key: "concern-key-0001" };

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person; a body cannot name another school, person or reporter", async () => {
    const { svc, calls } = rec();
    await svc.submitConcern(actor, concern); await svc.profiles(actor, {});
    expect(calls[0]).toMatchObject({ fn: "sg_concern_submit_v1", args: { p_tenant_id: T, p_actor_id: U } });
    expect(calls[1]).toMatchObject({ fn: "sup_profiles_v1", args: { p_tenant_id: T, p_actor_id: U } });
    for (const run of [
      () => svc.submitConcern(actor, { ...concern, tenant_id: ID }), () => svc.submitConcern(actor, { ...concern, reporter_user_id: ID }), () => svc.submitConcern(actor, { ...concern, reporter_kind: "staff" }),
      () => svc.createProfile(actor, { student_id: ID, diagnosis: "x" }), () => svc.createProfile(actor, { student_id: ID, created_by: ID2 }),
      () => svc.decidePlan(actor, ID, { approve: true, approved_by: ID2 }), () => svc.addEntry(actor, ID, { kind: "observation", source: "staff", body: "abc", author_user_id: ID2 }),
    ]) await expect((async () => run())()).rejects.toBeInstanceOf(ZodError);
    expect(calls).toHaveLength(2);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    const bad: Array<() => Promise<unknown>> = [
      () => svc.submitConcern(actor, { body: "x", idempotency_key: "short" }), () => svc.submitConcern(actor, { idempotency_key: "concern-key-0001", urgency: "panic" }),
      () => svc.createProfile(actor, { student_id: "nope" }), () => svc.createProfile(actor, { student_id: ID, review_due: "next week" }), () => svc.createProfile(actor, { student_id: ID, need_category_ids: ["a"] }),
      () => svc.assignDuty(actor, { user_id: ID, role: "principal" }), () => svc.saveOption(actor, { kind: "need_category", name: "No code here" }),
      () => svc.triage(actor, ID, { urgency: "extreme" }), () => svc.closeCase(actor, ID, { reason_code: "because", note: "A long enough note" }), () => svc.closeCase(actor, ID, { reason_code: "actions_complete", note: "short" }),
      () => svc.reopenCase(actor, ID, { reason_code: "no_further_action", note: "A long enough note" }), () => svc.addEntry(actor, ID, { kind: "diagnosis", source: "staff", body: "abc" }),
      () => svc.addEntry(actor, ID, { kind: "observation", source: "the_school_thinks", body: "abc" }), () => svc.requestBreakGlass(actor, ID, { reason: "too short", hours: 2, idempotency_key: "bg-key-0001" }),
      () => svc.requestBreakGlass(actor, ID, { reason: "A sufficiently long justification", hours: 9, idempotency_key: "bg-key-0001" }), () => svc.guardianConsent(actor, ID, { purpose: "everything", granted: true }),
      () => svc.recordConsent(actor, ID, { guardian_id: ID2, purpose: "progress_updates", granted: true, note: "" }), () => svc.createReferral(actor, { student_id: ID, to_role: "principal", reason: "abc", idempotency_key: "ref-key-0001" }),
      () => svc.saveItem(actor, ID, { kind: "diagnosis", body: "abc" }), () => svc.requestAccommodation(actor, ID, { kind: "magic", instruction: "abc" }), () => svc.cases(actor, { limit: "9999" }), () => svc.safeguardingAudit(actor, { limit: "9999" }),
    ];
    for (const run of bad) await expect((async () => run())()).rejects.toBeInstanceOf(ZodError);
    expect(calls).toHaveLength(0);
  });
  it("accepts well-formed requests and sends only declared fields", async () => {
    const { svc, calls } = rec();
    await svc.triage(actor, ID, { category_id: ID2, urgency: "urgent", reason_code: "initial_triage" });
    await svc.closeCase(actor, ID, { reason_code: "actions_complete", note: "All actions complete and reviewed" });
    await svc.updateProfile(actor, ID, { support_summary: "Updated", expected_version: 2 });
    expect(calls[0]).toMatchObject({ fn: "sg_case_triage_v1", args: { p_case_id: ID, p: { category_id: ID2, urgency: "urgent", reason_code: "initial_triage" } } });
    expect(calls[1]).toMatchObject({ fn: "sg_case_close_v1", args: { p_case_id: ID, p_reason_code: "actions_complete" } });
    expect(calls[2]).toMatchObject({ fn: "sup_profile_save_v1", args: { p: { id: ID, support_summary: "Updated" }, p_expected_version: 2 } });
  });
});

describe("a refused decision is one plain 403 that says nothing about the case", () => {
  it("maps denied to 403 without echoing the reason, for reads and for maker-checker steps", async () => {
    const { svc } = rec({ denied: "not_permitted" });
    for (const run of [() => svc.getCase(actor, ID), () => svc.decidePlan(actor, ID, { approve: true }), () => svc.decideAccommodation(actor, ID, { approve: true }), () => svc.assign(actor, ID, { lead_user_id: ID2 }),
      () => svc.closeCase(actor, ID, { reason_code: "actions_complete", note: "A long enough note" }), () => svc.grantAccess(actor, ID, { user_id: ID2, role: "reviewer" }), () => svc.assignDuty(actor, { user_id: ID2, role: "counsellor" }),
      () => svc.decideReferral(actor, ID, { accept: true }), () => svc.reviewBreakGlass(actor, ID, { note: "Looks right" })]) {
      const e = await (async () => run())().then(() => null, (x) => x);
      expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(403); expect(String((e as ApiError).message)).not.toMatch(/conflict|self|high_priority|not_permitted/i);
    }
  });
  it("passes an ordinary result through", async () => {
    const { svc } = rec({ id: ID, status: "open" });
    expect(await svc.getCase(actor, ID)).toEqual({ id: ID, status: "open" });
  });
});

describe("no case content leaks through the service layer", () => {
  it("the source has no logging, no direct tables and no provider calls", () => {
    for (const f of ["service.ts", "http.ts", "schemas.ts"]) {
      const src = readFileSync(join(process.cwd(), "lib", "modules", "student-support", f), "utf8");
      expect(src, f).not.toMatch(/console\.|fetch\(|\.from\(|process\.env|sendgrid|twilio|msg91|smtp/i);
    }
  });
  it("there is no diagnosis or medical field in any request shape", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "student-support", "schemas.ts"), "utf8");
    expect(src.replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")).not.toMatch(/diagnos|disorder|medical|icd10|condition/i);
  });
});

describe("every student support and safeguarding route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const files: string[] = [];
  for (const ns of ["student-support", "safeguarding"]) {
    (function walk(d: string) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") files.push(p); } })(join(process.cwd(), "app", "api", "v1", ns));
  }
  it("has the routes, each wrapped in tenantRoute with the gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(50);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(SUPPORT_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(60);
  });
  it("there is no bulk export or search route over safeguarding content, and no unauthenticated route", () => {
    const rel = files.map((f) => f.slice(join(process.cwd(), "app", "api", "v1").length));
    for (const f of rel.filter((x) => /safeguarding/.test(x))) expect(f).not.toMatch(/export|search|download/i);
    expect(rel.some((f) => /public/i.test(f))).toBe(false);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/student-support/route");
    expect((await GET(new Request("http://localhost/api/cron/student-support"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/student-support", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
