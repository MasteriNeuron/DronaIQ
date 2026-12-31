import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createAlumniAdvancementService } from "@/lib/modules/alumni/advancement/service";
import { directoryView } from "@/lib/modules/alumni/engine";
vi.mock("server-only", () => ({}));

/** The alumni advancement service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity and route guards, not database rules (those are in tests/db). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { db, calls, svc: createAlumniAdvancementService(db) };
}
const pledge = { campaign_id: ID, amount_paise: 100000, idempotency_key: "pledge-key-0001" };
const contribution = { campaign_id: ID, amount_paise: 100000, method: "bank_transfer", reference: "UTR12345678", received_on: "2026-12-10", idempotency_key: "contrib-key-0001" };

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person; a body cannot name another school, person or profile", async () => {
    const { svc, calls } = rec();
    await svc.me(actor); await svc.createPledge(actor, pledge);
    expect(calls[0]).toMatchObject({ fn: "alu_me_v1", args: { p_tenant_id: T, p_actor_id: U } });
    expect(calls[1]).toMatchObject({ fn: "alu_pledge_create_v1", args: { p_tenant_id: T, p_actor_id: U } });
    for (const run of [
      () => svc.createPledge(actor, { ...pledge, tenant_id: ID }), () => svc.updateMe(actor, { city: "Pune", profile_id: ID }), () => svc.updateMe(actor, { user_id: ID2 }),
      () => svc.setPrivacy(actor, { directory_consent: true, profile_id: ID }), () => svc.recordContribution(actor, { ...contribution, verified_by: ID }),
      () => svc.submitRequest(actor, { kind: "verification", payload: {}, idempotency_key: "req-key-0001", profile_id: ID }),
    ]) await expect((async () => run())()).rejects.toBeInstanceOf(ZodError);
    expect(calls).toHaveLength(2);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    const bad: Array<() => Promise<unknown>> = [
      () => svc.createProfile(actor, { full_name: "A", passing_year: 2020 }),
      () => svc.createProfile(actor, { full_name: "Asha Verma", passing_year: 1900 }),
      () => svc.createProfile(actor, { full_name: "Asha Verma", passing_year: 2020, phone: "9876543210" }),
      () => svc.createProfile(actor, { full_name: "Asha Verma", passing_year: 2020, status: "verified" }),
      () => svc.updateMe(actor, { status: "verified" }), () => svc.updateMe(actor, { passing_year: 1999 }), () => svc.updateMe(actor, { occupation: "astronaut" }),
      () => svc.setPrivacy(actor, { directory_consent: "yes" }),
      () => svc.submitRequest(actor, { kind: "salary", payload: {}, idempotency_key: "req-key-0001" }), () => svc.submitRequest(actor, { kind: "career_update", payload: {}, idempotency_key: "short" }),
      () => svc.decideProfile(actor, ID, {}), () => svc.merge(actor, ID, { merge_id: "nope", reason: "same person" }), () => svc.archive(actor, ID, { reason: "x" }),
      () => svc.saveGroup(actor, { code: "Bad Code", name: "A group", kind: "batch" }), () => svc.saveGroup(actor, { code: "a-group", name: "A group", kind: "club" }),
      () => svc.setMentoring(actor, { topics: Array(13).fill("topic") }), () => svc.requestMentorship(actor, { target_profile_id: ID, topic: "x", idempotency_key: "ment-key-0001" }),
      () => svc.logSession(actor, ID, { held_on: "today", minutes: 30 }), () => svc.logSession(actor, ID, { held_on: "2026-12-01", minutes: 1 }),
      () => svc.rsvp(actor, ID, { status: "going", guest_count: 9, idempotency_key: "rsvp-key-0001" }), () => svc.rsvp(actor, ID, { status: "attended", idempotency_key: "rsvp-key-0001" }),
      () => svc.proposeEvent(actor, { title: "Reunion", kind: "party", starts_at: "2027-03-01T10:00:00Z" }), () => svc.proposeEvent(actor, { title: "Reunion", kind: "reunion", starts_at: "next month" }),
      () => svc.saveCampaign(actor, { code: "c-2027", title: "Scholarship", category: "scholarship", restriction: "restricted", goal_paise: 5, starts_on: "2026-12-01", ends_on: "2027-06-30" }),
      () => svc.saveCampaign(actor, { code: "c-2027", title: "Scholarship", category: "gambling", restriction: "restricted", goal_paise: 500000, starts_on: "2026-12-01", ends_on: "2027-06-30" }),
      () => svc.saveCampaign(actor, { code: "c-2027", title: "Scholarship", category: "scholarship", restriction: "restricted", goal_paise: 12.5, starts_on: "2026-12-01", ends_on: "2027-06-30" }),
      () => svc.createPledge(actor, { ...pledge, amount_paise: -1 }), () => svc.createPledge(actor, { ...pledge, idempotency_key: "short" }), () => svc.createPledge(actor, { ...pledge, frequency: "weekly" }),
      () => svc.createPledge(actor, { ...pledge, status: "received" }),
      () => svc.recordContribution(actor, { ...contribution, reference: "4111 1111 1111 1111" }), () => svc.recordContribution(actor, { ...contribution, method: "card" }),
      () => svc.recordContribution(actor, { ...contribution, card_number: "4111111111111111", cvv: "123" }), () => svc.recordContribution(actor, { ...contribution, upi_id: "someone@bank" }),
      () => svc.recordContribution(actor, { ...contribution, state: "verified" }), () => svc.decideContribution(actor, ID, {}), () => svc.reverseContribution(actor, ID, { reason: "x" }),
      () => svc.contributions(actor, {}), () => svc.contributions(actor, { campaign_id: ID, limit: "9999" }), () => svc.pledges(actor, {}),
      () => svc.linkDocument(actor, { ref_type: "payment", ref_id: ID, document_id: ID2, kind: "acknowledgement" }), () => svc.linkDocument(actor, { ref_type: "contribution", ref_id: ID, document_id: ID2, kind: "tax_receipt" }),
      () => svc.announce(actor, { kind: "spam", title: "Hello there", body: "A message", idempotency_key: "announce-key-1" }), () => svc.announce(actor, { kind: "newsletter", title: "Hello there", body: "A message" }),
      () => svc.report(actor, "alumni_by_year", { from: "yesterday" }), () => svc.export(actor, "alumni", { limit: "5" }), () => svc.audit(actor, { limit: "100000" }),
    ];
    for (const run of bad) await expect((async () => run())()).rejects.toBeInstanceOf(ZodError);
    expect(calls).toHaveLength(0);
  });
  it("maps good bodies to the database functions' arguments", async () => {
    const { svc, calls } = rec();
    await svc.updateMe(actor, { city: "Pune", expected_version: 3 });
    await svc.rsvp(actor, ID, { status: "going", guest_count: 1, guests: [{ name: "Guest One" }], idempotency_key: "rsvp-key-0001" });
    await svc.recordContribution(actor, contribution);
    await svc.decideContribution(actor, ID, { approve: false, note: "No matching credit" });
    await svc.report(actor, "campaign_performance", { campus_id: ID2, from: "2026-01-01" });
    await svc.fromStudent(actor, ID, { programme: "Science" });
    expect(calls[0]).toMatchObject({ fn: "alu_me_update_v1", args: { p: { city: "Pune" }, p_expected_version: 3 } });
    expect(calls[0]!.args.p).not.toHaveProperty("expected_version");
    expect(calls[1]).toMatchObject({ fn: "alu_rsvp_v1", args: { p_event_id: ID, p_idempotency_key: "rsvp-key-0001", p: { status: "going", guest_count: 1 } } });
    expect(calls[2]).toMatchObject({ fn: "alu_contribution_record_v1", args: { p: { reference: "UTR12345678", method: "bank_transfer" } } });
    expect(calls[3]).toMatchObject({ fn: "alu_contribution_decide_v1", args: { p_contribution_id: ID, p_approve: false, p_note: "No matching credit" } });
    expect(calls[4]).toMatchObject({ fn: "alu_report_v1", args: { p_kind: "campaign_performance", p: { campus_id: ID2, from: "2026-01-01" } } });
    expect(calls[5]).toMatchObject({ fn: "alu_profile_from_student_v1", args: { p_student_id: ID } });
  });
});

describe("a refused decision becomes HTTP 403, and database refusals pass through the shared error mapping", () => {
  it("turns the database's denied marker into 403 for every separation-of-duties action", async () => {
    const { svc } = rec({ denied: "self_approval" });
    for (const run of [
      () => svc.decideProfile(actor, ID, { approve: true }), () => svc.decideRequest(actor, ID, { approve: true }), () => svc.decideMember(actor, ID, { approve: true }),
      () => svc.decideEvent(actor, ID, { approve: true }), () => svc.decideCampaign(actor, ID, { approve: true }), () => svc.decideContribution(actor, ID, { approve: true }),
    ]) await expect((async () => run())()).rejects.toMatchObject({ status: 403 });
  });
  it("raises a database error as an RpcError the route layer maps", async () => {
    const db: Rpc = { rpc: () => Promise.resolve({ data: null, error: { code: "42501", message: "not allowed" } }) };
    await expect(createAlumniAdvancementService(db).me(actor)).rejects.toMatchObject({ code: "42501" });
  });
  it("answers an unknown report or export kind with 404 and does not reach the database", async () => {
    const { svc, calls } = rec();
    await expect((async () => svc.report(actor, "donor_list", {}))()).rejects.toBeInstanceOf(ApiError);
    await expect((async () => svc.export(actor, "donors", {}))()).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe("no payment secret and no private student record has a way in", () => {
  it("the request schemas have no field for a card, CVV, UPI credential, provider token, tax number or bank account", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "alumni", "advancement", "schemas.ts"), "utf8");
    expect(src).not.toMatch(/card_number|cvv|upi_pin|upi_id|provider_token|access_token|secret|pan_number|tax_id|account_number|ifsc/i);
  });
  it("the service never reads another module's private tables or talks to a payment provider", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "alumni", "advancement", "service.ts"), "utf8");
    expect(src).not.toMatch(/\.from\(|createAdminClient|fetch\(|razorpay|stripe|payu|gateway/i);
  });
});

describe("the public directory feed honours the per-field choices", () => {
  const row = { full_name: "Asha", passing_year: 2018, city: "Pune", country: "India", occupation: "employed" as const, organisation: "Acme", designation: "Engineer", institution: null, field_or_course: null, achievements: null,
    linkedin_url: null, instagram_url: null, scholar_url: null, website_url: null, directory_consent: true, status: "verified" };
  it("hides what the person switched off, and keeps older rows without choices as before", () => {
    const [hidden] = directoryView([{ ...row, show_graduation: false, show_employment: false, show_city: false }]);
    expect(hidden).toMatchObject({ passing_year: null, city: null, country: null, occupation: null, organisation: null, designation: null });
    const [legacy] = directoryView([row]);
    expect(legacy).toMatchObject({ passing_year: 2018, city: "Pune", organisation: "Acme" });
    expect(directoryView([{ ...row, directory_consent: false }])).toHaveLength(0);
  });
});

describe("every alumni advancement route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const root = join(process.cwd(), "app", "api", "v1", "alumni");
  const files: string[] = [];
  // The legacy routes (GET list, PATCH [id], POST [id]/review) predate this module and keep their own gate.
  (function walk(d: string, depth = 0) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) { if (depth === 0 && n === "[id]") continue; walk(p, depth + 1); } else if (n === "route.ts" && depth > 0) files.push(p);
    }
  })(root);
  it("has the routes, each wrapped in tenantRoute with the alumni gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(60);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(ALUMNI_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(75);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/alumni/route");
    expect((await GET(new Request("http://localhost/api/cron/alumni"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/alumni", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
