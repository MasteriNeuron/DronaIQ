import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createHostelService } from "@/lib/modules/hostel/service";
vi.mock("server-only", () => ({}));
import { createHostelClearanceAdapter, createDefaultClearanceAdapters } from "@/lib/modules/certificates/clearance-adapters";

/** The hostel service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity and route guards, not database rules (those are in tests/db). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data: typeof data === "function" ? (data as (f: string) => unknown)(fn) : data, error: null }); } };
  return { db, calls, svc: createHostelService(db) };
}

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person, and a body cannot override them", async () => {
    const { svc, calls } = rec();
    await svc.apply(actor, { student_id: ID, academic_session_id: ID2, idempotency_key: "idem-key-0001" });
    expect(calls[0]).toMatchObject({ fn: "hst_apply_v1", args: { p_tenant_id: T, p_actor_id: U } });
    await expect((async () => svc.apply(actor, { student_id: ID, academic_session_id: ID2, idempotency_key: "idem-key-0001", tenant_id: "x", actor_id: "y" }))()).rejects.toThrow();
    await expect((async () => svc.createHostel(actor, { code: "BH1", name: "Boys One", kind: "boys", p_tenant_id: ID }))()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    await expect((async () => svc.createHostel(actor, { code: "bad code", name: "Boys One", kind: "boys" }))()).rejects.toThrow();
    await expect((async () => svc.createHostel(actor, { code: "BH1", name: "Boys One", kind: "robots" }))()).rejects.toThrow();
    await expect((async () => svc.requestLeave(actor, { student_id: "not-a-uuid", kind: "home", from_at: "2026-12-24T10:00:00+05:30", to_at: "2026-12-25T10:00:00+05:30", reason: "Family", idempotency_key: "idem-key-0002" }))()).rejects.toThrow();
    await expect((async () => svc.requestLeave(actor, { student_id: ID, kind: "home", from_at: "tomorrow", to_at: "later", reason: "Family function", idempotency_key: "idem-key-0002" }))()).rejects.toThrow();
    await expect((async () => svc.requestVisitor(actor, { hostel_id: ID, student_id: ID2, visitor_name: "Visitor One", phone: "12345", relationship: "Uncle", id_proof_type: "pan", purpose: "Meet", expected_at: "2026-12-24T10:00:00+05:30", idempotency_key: "idem-key-0003" }))()).rejects.toThrow();
    await expect((async () => svc.markRollcall(actor, ID, { marks: [] }))()).rejects.toThrow();
    await expect((async () => svc.markRollcall(actor, ID, { marks: [{ student_id: ID2, status: "on_leave" }] }))()).rejects.toThrow();
    await expect((async () => svc.checkOut(actor, ID, { reason: "x" }))()).rejects.toThrow();
    await expect((async () => svc.linkRequest(actor, ID, {}))()).rejects.toThrow();
    await expect((async () => svc.reportIncident(actor, ID, { kind: "discipline", severity: "extreme", summary: "Shouting", idempotency_key: "idem-key-0004" }))()).rejects.toThrow();
    await expect((async () => svc.incidents(actor, ID, { limit: "9999" }))()).rejects.toThrow();
    await expect((async () => svc.report(actor, "everything", {}))()).rejects.toBeInstanceOf(ApiError);
    await expect((async () => svc.report(actor, "leaves", { from: "yesterday" }))()).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
  it("maps good bodies to the database functions' arguments", async () => {
    const { svc, calls } = rec();
    await svc.decideApplication(actor, ID, { decision: "waitlist", priority: 7 });
    await svc.offer(actor, ID, { bed_id: ID2, expires_hours: 24 });
    await svc.requestTransfer(actor, ID, { to_bed_id: ID2, reason: "Quieter room" });
    await svc.markRollcall(actor, ID, { marks: [{ student_id: ID2, status: "absent", note: "Not in room" }] });
    await svc.requestVisitor(actor, { hostel_id: ID, student_id: ID2, visitor_name: "Visitor One", phone: "+919800000099", relationship: "Uncle", id_proof_type: "pan", purpose: "Meet nephew", expected_at: "2026-12-24T10:00:00+05:30", idempotency_key: "idem-key-0005" });
    await svc.updateHostel(actor, ID, { name: "Boys One Renamed", expected_version: 3 });
    expect(calls.map((c) => c.fn)).toEqual(["hst_application_decide_v1", "hst_offer_v1", "hst_transfer_request_v1", "hst_rollcall_mark_v1", "hst_visitor_request_v1", "hst_hostel_update_v1"]);
    expect(calls[0]!.args).toMatchObject({ p_application_id: ID, p_decision: "waitlist", p_priority: 7, p_note: null });
    expect(calls[1]!.args).toMatchObject({ p_bed_id: ID2, p_expires_hours: 24 });
    expect(calls[4]!.args).toMatchObject({ p_hostel_id: ID }); expect((calls[4]!.args.p as Record<string, unknown>).hostel_id).toBeUndefined();
    expect(calls[5]!.args).toMatchObject({ p_expected_version: 3, p: { name: "Boys One Renamed" } });
  });
});

describe("a refused decision becomes HTTP 403, and database refusals pass through the shared error mapping", () => {
  it("turns the database's self-decision marker into 403 for every maker-checker action", async () => {
    const { svc } = rec({ denied: "self_decision" });
    for (const run of [
      () => svc.decideApplication(actor, ID, { decision: "approve" }), () => svc.offer(actor, ID, {}), () => svc.decideTransfer(actor, ID, { approve: true }),
      () => svc.decideLeave(actor, ID, { approve: true }), () => svc.decideVisitor(actor, ID, { approve: true }), () => svc.updateIncident(actor, ID, { status: "closed", resolution: "Done" }),
    ]) await expect(run()).rejects.toMatchObject({ status: 403 });
  });
  it("raises a database error as an RpcError the route layer maps", async () => {
    const db: Rpc = { rpc: () => Promise.resolve({ data: null, error: { code: "42501", message: "not allowed" } }) };
    await expect(createHostelService(db).dashboard(actor)).rejects.toMatchObject({ code: "42501" });
  });
  it("answers an unknown report kind with 404 and does not reach the database", async () => {
    const { svc, calls } = rec();
    await expect((async () => svc.report(actor, "payroll", {}))()).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe("the other modules' contracts", () => {
  it("M32 gets a roster call that takes only a hostel and a date", async () => {
    const { svc, calls } = rec({ boarders: [] });
    await svc.messRoster(actor, ID, { on: "2026-12-24" });
    expect(calls[0]).toMatchObject({ fn: "hst_mess_roster_v1", args: { p_hostel_id: ID, p_on: "2026-12-24" } });
  });
  it("M25 hostel clearance: never boarded, cleared, outstanding and unreachable are told apart, and nothing is invented on failure", async () => {
    const mk = (data: unknown, error: unknown = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) }) as never;
    const input = { tenantId: T, studentId: ID, staffId: null };
    expect(await createHostelClearanceAdapter(mk({ cleared: true, ever_boarded: false })).check(input)).toMatchObject({ status: "not_applicable", externalStatus: "verified" });
    expect(await createHostelClearanceAdapter(mk({ cleared: true, ever_boarded: true })).check(input)).toMatchObject({ status: "cleared", externalStatus: "verified" });
    const open = await createHostelClearanceAdapter(mk({ cleared: false, ever_boarded: true, live_places: 1, open_leaves: 0, billing_blocked: 0, unpaid_invoices: 2 })).check(input);
    expect(open).toMatchObject({ status: "pending", externalStatus: "verified", metadata: { live_places: 1, unpaid_invoices: 2 } });
    expect(await createHostelClearanceAdapter(mk(null, { message: "down" })).check(input)).toMatchObject({ status: "pending", externalStatus: "manual" });
    expect(await createHostelClearanceAdapter(mk({ cleared: true })).check({ tenantId: T, studentId: null, staffId: ID })).toMatchObject({ status: "pending", externalStatus: "manual" });
    expect(createDefaultClearanceAdapters(mk(null)).hostel.sourceModule).toBe("module_31_hostel");
  });
});

describe("every hostel route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const root = join(process.cwd(), "app", "api", "v1", "hostel");
  const files: string[] = [];
  (function walk(d: string) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") files.push(p); } })(root);
  it("has the routes, each wrapped in tenantRoute with the hostel gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(50);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(HOSTEL_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(60);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/hostel/route");
    expect((await GET(new Request("http://localhost/api/cron/hostel"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/hostel", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
