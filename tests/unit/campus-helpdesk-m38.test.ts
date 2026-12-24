import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createHelpdeskService } from "@/lib/modules/helpdesk/service";
vi.mock("server-only", () => ({}));

/** The helpdesk service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity, the refusal mapping and route guards, not database rules (those are in the database tests). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { db, calls, svc: createHelpdeskService(db) };
}
const ticket = { idempotency_key: "ticket-key-00001", campus_id: ID, service_id: ID2, subject: "Projector will not start" };

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person; a body cannot name another school, actor or assignee-by-proxy", async () => {
    const { svc, calls } = rec();
    await svc.createTicket(actor, ticket); await svc.tickets(actor, {});
    expect(calls[0]).toMatchObject({ fn: "hdk_ticket_create_v1", args: { p_tenant_id: T, p_actor_id: U, p_idempotency_key: "ticket-key-00001" } });
    expect((calls[0]!.args as { p: Record<string, unknown> }).p).not.toHaveProperty("idempotency_key");
    expect(calls[1]).toMatchObject({ fn: "hdk_tickets_v1", args: { p_tenant_id: T, p_actor_id: U } });
    for (const run of [
      () => svc.createTicket(actor, { ...ticket, tenant_id: ID }), () => svc.createTicket(actor, { ...ticket, created_by: ID2 }), () => svc.createTicket(actor, { ...ticket, actor_id: ID2 }),
      () => svc.assignDuty(actor, { user_id: ID, role: "agent", granted_by: ID2 }), () => svc.decideApproval(actor, ID, { decision: "approved", reason: "Within budget", decided_by: ID2 }),
      () => svc.addMessage(actor, ID, { kind: "reply", body: "Hello", author_user_id: ID2 }), () => svc.rate(actor, ID, { rating: 5, user_id: ID2 }),
    ]) await expect((async () => run())()).rejects.toThrow();
    expect(calls).toHaveLength(2);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    const bad: Array<() => Promise<unknown>> = [
      () => svc.createTicket(actor, { ...ticket, subject: "ab" }), () => svc.createTicket(actor, { ...ticket, campus_id: "nope" }), () => svc.createTicket(actor, { ...ticket, idempotency_key: "short" }),
      () => svc.createTicket(actor, { ...ticket, priority: "critical" }), () => svc.createTicket(actor, { ...ticket, source: "email" }), () => svc.createTicket(actor, { ...ticket, source: "module_link" }),
      () => svc.createTicket(actor, { ...ticket, request_type: "wish" }), () => svc.createTicket(actor, { campus_id: ID, subject: "No key given here" }),
      () => svc.setStatus(actor, ID, { expected_version: 1, to: "closed" }), () => svc.setStatus(actor, ID, { expected_version: 1, to: "resolved" }), () => svc.setStatus(actor, ID, { to: "in_progress" }),
      () => svc.setStatus(actor, ID, { expected_version: 0, to: "in_progress" }), () => svc.resolve(actor, ID, { expected_version: 1, resolution_code: "magic", resolution_summary: "Done" }),
      () => svc.resolve(actor, ID, { expected_version: 1, resolution_code: "fixed" }), () => svc.reopen(actor, ID, { expected_version: 1 }), () => svc.cancel(actor, ID, { expected_version: 1 }),
      () => svc.duplicate(actor, ID, { expected_version: 1 }), () => svc.assign(actor, ID, { user_id: ID2 }), () => svc.assign(actor, ID, { expected_version: 1, user_id: "nope" }),
      () => svc.addMessage(actor, ID, { kind: "shout", body: "Hello" }), () => svc.addMessage(actor, ID, { kind: "reply", body: "" }), () => svc.addMessage(actor, ID, { kind: "reply", body: "x".repeat(4001) }),
      () => svc.addMessage(actor, ID, { kind: "internal_note", body: "Note", mentions: Array.from({ length: 11 }, () => ID2) }),
      () => svc.addAttachment(actor, ID, {}), () => svc.addAttachment(actor, ID, { document_id: ID2, visibility: "public" }), () => svc.addAttachment(actor, ID, { document_id: ID2, classification: "medical" }),
      () => svc.addRef(actor, ID, { module: "M22", ref_type: "fac_request", ref_id: ID2 }), () => svc.addRef(actor, ID, { module: "M34", ref_type: "fac_request", ref_id: ID2 }),
      () => svc.addRef(actor, ID, { module: "M23", ref_type: "student_record", ref_id: ID2 }), () => svc.refsFor(actor, { ref_type: "fac_request" }),
      () => svc.decideApproval(actor, ID, { decision: "maybe", reason: "Unsure" }), () => svc.decideApproval(actor, ID, { decision: "approved" }), () => svc.requestApproval(actor, ID, { reason: "No version here" }),
      () => svc.rate(actor, ID, { rating: 6 }), () => svc.rate(actor, ID, { rating: 0 }), () => svc.assignDuty(actor, { user_id: ID, role: "principal" }), () => svc.assignDuty(actor, { user_id: "nope", role: "agent" }),
      () => svc.createService(actor, { name: "Service", category_id: ID, queue_id: ID2, form_schema: [{ key: "a", label: "A", type: "script" }] }), () => svc.createCategory(actor, { code: "bad code!", name: "Category", family: "it" }),
      () => svc.createCategory(actor, { code: "IT-1", name: "Category", family: "medical" }), () => svc.createCalendar(actor, { name: "Calendar", work_days: [0] }), () => svc.createCalendar(actor, { name: "Calendar", work_days: [8] }),
      () => svc.createSlaPolicy(actor, { name: "Policy", targets: [{ priority: "extreme", first_response_min: 5, resolution_min: 10 }] }), () => svc.createArticle(actor, { title: "ab", body: "Body" }),
      () => svc.reviewArticle(actor, ID, { decision: "approve" }), () => svc.articleFeedback(actor, ID, {}), () => svc.suggest(actor, { service_id: "nope" }),
      () => svc.report(actor, { kind: "everything" }), () => svc.report(actor, { kind: "volume", export: "yes please" }), () => svc.report(actor, { kind: "volume", from: "yesterday" }),
      () => svc.auditTrail(actor, { limit: "-1" }), () => svc.tickets(actor, { status: "deleted" }), () => svc.tickets(actor, { limit: "abc" }), () => svc.tickets(actor, { sql: "1=1" }),
    ];
    for (const [i, run] of bad.entries()) { const e = await (async () => run())().then(() => null, (x) => x); expect(e, `bad[${i}] ${run.toString().slice(0, 90)}`).toBeInstanceOf(ZodError); }
    expect(calls).toHaveLength(0);
  });
  it("accepts well-formed requests and sends only declared fields", async () => {
    const { svc, calls } = rec();
    await svc.setStatus(actor, ID, { expected_version: 3, to: "awaiting_requester", note: "Please send a photo" });
    await svc.resolve(actor, ID, { expected_version: 4, resolution_code: "fixed", resolution_summary: "Replaced the cable" });
    await svc.reopen(actor, ID, { expected_version: 5, reason: "It broke again" });
    await svc.report(actor, { kind: "sla_response", campus_id: ID, from: "2026-12-01", to: "2026-12-31" });
    await svc.decideApproval(actor, ID, { decision: "approved", reason: "Within the term budget" });
    await svc.addRef(actor, ID, { module: "M23", ref_type: "fac_request", ref_id: ID2 });
    expect(calls[0]).toMatchObject({ fn: "hdk_ticket_status_v1", args: { p_ticket_id: ID, p_to: "awaiting_requester", p_note: "Please send a photo", p_expected_version: 3 } });
    expect(calls[1]).toMatchObject({ fn: "hdk_ticket_resolve_v1", args: { p_ticket_id: ID, p: { expected_version: 4, resolution_code: "fixed" } } });
    expect(calls[2]).toMatchObject({ fn: "hdk_ticket_reopen_v1", args: { p_ticket_id: ID, p_reason: "It broke again", p_expected_version: 5 } });
    expect(calls[3]).toMatchObject({ fn: "hdk_report_v1", args: { p_kind: "sla_response", p: { campus_id: ID, from: "2026-12-01", to: "2026-12-31" } } });
    expect((calls[3]!.args as { p: Record<string, unknown> }).p).not.toHaveProperty("kind");
    expect(calls[4]).toMatchObject({ fn: "hdk_approval_decide_v1", args: { p_approval_id: ID, p_decision: "approved" } });
    expect(calls[5]).toMatchObject({ fn: "hdk_ref_add_v1", args: { p_ticket_id: ID, p: { module: "M23", ref_type: "fac_request", ref_id: ID2 } } });
  });
});

describe("a refused decision is one plain 403 that says nothing about why", () => {
  it("maps denied to 403 without echoing the reason, for assignment, approval, escalation, export, publication and restricted files", async () => {
    const { svc } = rec({ denied: "maker_checker" });
    for (const run of [
      () => svc.assign(actor, ID, { expected_version: 1, user_id: ID2 }), () => svc.decideApproval(actor, ID, { decision: "approved", reason: "Approving my own" }), () => svc.escalate(actor, ID, { expected_version: 1, reason: "Urgent" }),
      () => svc.report(actor, { kind: "volume", export: "true" }), () => svc.reviewArticle(actor, ID, { decision: "publish" }), () => svc.assignDuty(actor, { user_id: ID2, role: "helpdesk_admin" }),
      () => svc.attachmentDocument(actor, ID, ID2), () => svc.slaRecalc(actor, ID, { expected_version: 1, reason: "Policy changed" }),
    ]) {
      const e = await (async () => run())().then(() => null, (x) => x);
      expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(403); expect(String((e as ApiError).message)).not.toMatch(/maker|checker|self|approval|restricted|conflict|denied|duty/i);
    }
  });
  it("passes an ordinary result through", async () => {
    const { svc } = rec({ id: ID, status: "submitted" });
    expect(await svc.ticket(actor, ID)).toEqual({ id: ID, status: "submitted" });
  });
});

describe("the service layer stays inside its boundary", () => {
  it("the source has no logging, no direct tables, no email, messaging or provider calls", () => {
    for (const f of ["service.ts", "http.ts", "schemas.ts"]) {
      const src = readFileSync(join(process.cwd(), "lib", "modules", "helpdesk", f), "utf8");
      expect(src, f).not.toMatch(/console\.|fetch\(|\.from\(|process\.env|sendgrid|twilio|msg91|smtp|imap|pop3|webhook/i);
    }
  });
  it("no request shape carries a secret, a medical or safeguarding field, or an email-ingestion claim", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "helpdesk", "schemas.ts"), "utf8").replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/\b(password|passcode|api_key|token|secret|diagnosis|medication|safeguarding_concern|disclosure|inbound_email|mailbox)\s*:/i);
  });
});

describe("every helpdesk route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const files: string[] = [];
  (function walk(d: string) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") files.push(p); } })(join(process.cwd(), "app", "api", "v1", "helpdesk"));
  it("has the routes, each wrapped in tenantRoute with the gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(55);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(HDK_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(70);
  });
  it("there is no bulk export, no public route, no inbound email route and no delete of a ticket", () => {
    const rel = files.map((f) => f.slice(join(process.cwd(), "app", "api", "v1").length));
    for (const f of rel) expect(f).not.toMatch(/download|public|inbound|email|mail|webhook/i);
    for (const f of files) if (/tickets[\\/]\[[^\]]+\][\\/]route\.ts$/.test(f)) expect(readFileSync(f, "utf8")).not.toMatch(/export const DELETE/);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/helpdesk/route");
    expect((await GET(new Request("http://localhost/api/cron/helpdesk"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/helpdesk", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
