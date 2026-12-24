import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, api as mkApi, seedRec, hex, type Exec } from "./rec-fixture";

/**
 * Module 14 concurrency on a REAL PostgreSQL server (separate connections = separate backend processes).
 * Enabled only when REC_PG_URL (or M9_PG_URL) names a local disposable server. Verifies the locks, unique constraints and idempotency the PGlite single-connection tests cannot.
 */
type Conn = Awaited<ReturnType<Awaited<ReturnType<typeof createRealDb>>["conn"]>>;
const exec = (c: Conn): Exec => ({
  /** Direct SQL (assertions and time travel) runs as the superuser; every RPC runs as service_role like the app. */
  async q(sql, p) { await c.query("reset role"); try { return (await c.query(sql, p as unknown[])).rows; } finally { await c.query("set role service_role"); } },
  async R(fn, args) {
    const keys = Object.keys(args);
    const r = await c.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => args[k]));
    return r.rows[0].r;
  },
});
const code = (e: unknown) => (e as { code?: string }).code ?? String(e);
const settle = async <T>(ps: Promise<T>[]) => (await Promise.allSettled(ps)).map((r) => (r.status === "fulfilled" ? { ok: true as const, v: r.value } : { ok: false as const, code: code(r.reason) }));

describe.runIf(pgEnabled)("Module 14 on real PostgreSQL", () => {
  let d: Awaited<ReturnType<typeof createRealDb>>;
  let conns: Conn[]; let xs: Exec[]; let a: ReturnType<typeof mkApi>;
  beforeAll(async () => {
    d = await createRealDb();
    conns = []; for (let i = 0; i < 8; i++) conns.push(await d.conn());
    xs = conns.map(exec);
    for (const c of conns) await c.query("set role service_role");
    await conns[0]!.query("reset role"); await seedRec(xs[0]!); await conns[0]!.query("set role service_role");
    a = mkApi(xs[0]!);
  }, 300_000);
  afterAll(async () => { await d?.drop(); });
  const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });

  it("applies every migration on a real server", async () => {
    const r = await xs[0]!.q<{ n: number }>(`select count(*)::int n from pg_tables where schemaname = 'public' and tablename like 'rec\\_%'`);
    expect(r[0]!.n).toBe(30);
  });

  it("the same application key from 8 connections creates exactly one application; a different key for the same posting loses cleanly", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const cand = await a.candidate();
    const args = A(U.admin, { p_posting_id: post, p_candidate_id: cand, p_answers: JSON.stringify({ cover: "Hello there" }), p_idempotency_key: "concurrent-key-1" });
    const res = await settle(xs.map((x) => x.R<{ application_id: string; replayed: boolean }>("submit_rec_application", args)));
    const ok = res.filter((r) => r.ok) as { ok: true; v: { application_id: string; replayed: boolean } }[];
    expect(ok.length).toBe(8); expect(new Set(ok.map((o) => o.v.application_id)).size).toBe(1); expect(ok.filter((o) => !o.v.replayed).length).toBe(1);
    const c2 = await a.candidate(); const post2 = post;
    const diff = await settle(xs.slice(0, 6).map((x, i) => x.R("submit_rec_application", A(U.admin, { p_posting_id: post2, p_candidate_id: c2, p_answers: JSON.stringify({ cover: "Hello there" }), p_idempotency_key: `different-key-${i}-x` }))));
    expect(diff.filter((r) => r.ok).length).toBe(1);
    expect(diff.filter((r) => !r.ok).every((r) => !r.ok && r.code === "P0409")).toBe(true);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.rec_applications where posting_id = $1`, [post]))[0]!.n).toBe(2);
  });

  it("registering the same email concurrently yields one candidate", async () => {
    const args = A(U.admin, { p_full_name: "Concurrent Person", p_email: "concurrent@example.test", p_phone: null, p_qualification: null, p_experience_years: null, p_source: "direct", p_referrer_user_id: null, p_notice_version: "v1", p_consent_processing: true, p_consent_talent_pool: false, p_consent_evidence: null });
    const res = await settle(xs.map((x) => x.R<{ candidate_id: string; replayed: boolean }>("register_rec_candidate", args)));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(new Set(res.map((r) => (r.ok ? r.v.candidate_id : ""))).size).toBe(1);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.rec_candidates where email = 'concurrent@example.test'`))[0]!.n).toBe(1);
  });

  it("concurrent requisitions cannot exceed a plan's headcount", async () => {
    const plan = await xs[0]!.R<{ plan_id: string }>("upsert_rec_workforce_plan", A(U.admin, { p_academic_year: "2027-28", p_department: "History", p_designation: "TGT History", p_planned: 2, p_current: 0, p_budget_paise: null, p_notes: null }));
    await xs[0]!.R("approve_rec_workforce_plan", A(U.principal, { p_plan_id: plan.plan_id }));
    const res = await settle(xs.slice(0, 6).map((x) => x.R("create_rec_requisition", A(U.admin, { p_plan_id: plan.plan_id, p_department: "History", p_designation: "TGT History", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Concurrent growth need", p_target_join_date: null }))));
    expect(res.filter((r) => r.ok).length).toBe(2);
    expect(res.filter((r) => !r.ok).every((r) => !r.ok && r.code === "P0422")).toBe(true);
    const codes = await xs[0]!.q<{ code: string }>(`select code from public.rec_requisitions where plan_id = $1`, [plan.plan_id]);
    expect(new Set(codes.map((c) => c.code)).size).toBe(2);
  });

  it("two approvers racing on a one-level requisition produce one approval", async () => {
    const c = await xs[0]!.R<{ requisition_id: string }>("create_rec_requisition", A(U.admin, { p_plan_id: null, p_department: "Music", p_designation: "Music teacher", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Music room reopening", p_target_join_date: null }));
    await xs[0]!.R("submit_rec_requisition", A(U.admin, { p_requisition_id: c.requisition_id }));
    const res = await settle(xs.slice(0, 6).map((x, i) => x.R("decide_rec_requisition", A(i % 2 ? U.principal : U.principal2, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Racing approval" }))));
    expect(res.filter((r) => r.ok).length).toBe(1);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.rec_approvals where entity_id = $1`, [c.requisition_id]))[0]!.n).toBe(1);
  });

  it("a panelist cannot be double-booked by parallel scheduling", async () => {
    const req = await a.requisition({ headcount: 5 }); const post = await a.posting(req, { vacancies: 5 }); const tpl = await a.scorecardTemplate();
    const apps: string[] = [];
    for (let i = 0; i < 5; i++) { const app = await a.apply(post, await a.candidate()); await a.move(app, "screening"); await a.move(app, "shortlisted"); apps.push(app); }
    const at = new Date(Date.now() + 200 * 3_600_000);
    const res = await settle(apps.map((app, i) => xs[i]!.R("schedule_rec_interview", A(U.admin, { p_application_id: app, p_template_id: tpl, p_mode: "video", p_starts_at: at.toISOString(), p_ends_at: new Date(at.getTime() + 3_600_000).toISOString(), p_location_ref: null, p_panel: JSON.stringify([{ user_id: U.t1, role: "lead" }, { user_id: i % 2 ? U.t2 : U.t3, role: "member" }]) }))));
    expect(res.filter((r) => r.ok).length).toBe(1);                                  // t1 is on every panel, so only one interview can hold that hour
    expect(res.filter((r) => !r.ok).every((r) => !r.ok && r.code === "P0409")).toBe(true);
  });

  it("only one offer can take the last vacancy", async () => {
    const req = await a.requisition({ headcount: 1 }); const post = await a.posting(req);
    const apps: string[] = [];
    for (let i = 0; i < 5; i++) { const app = await a.apply(post, await a.candidate()); await a.interviewed(app); apps.push(app); }
    const res = await settle(apps.map((app, i) => xs[i]!.R("create_rec_offer", A(U.admin, { p_application_id: app, p_components: JSON.stringify([{ code: "basic", annual_paise: 30_000_000 }]), p_designation: "PGT", p_joining_date: new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10) }))));
    expect(res.filter((r) => r.ok).length).toBe(1);
    expect(res.filter((r) => !r.ok).every((r) => !r.ok && r.code === "P0422")).toBe(true);
  });

  it("an offer token used from 8 connections accepts once and the rest replay; the verification check exists once", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const cand = await a.candidate(); const app = await a.apply(post, cand); await a.interviewed(app);
    const o = await a.offer(app); await a.approveOffer(o.offer_id); const tok = await a.release(o.offer_id);
    const res = await settle(xs.map((x) => x.R<{ status: string; replayed: boolean }>("respond_rec_offer_by_token", { p_token_sha256: tok, p_decision: "accept", p_note: null })));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(res.filter((r) => r.ok && !r.v.replayed).length).toBe(1);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.rec_verification_checks where application_id = $1`, [app]))[0]!.n).toBe(1);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.rec_application_events where application_id = $1 and event_kind = 'offer_accepted'`, [app]))[0]!.n).toBe(1);
    const mixed = await settle([0, 1, 2, 3].map((i) => xs[i]!.R("respond_rec_offer_by_token", { p_token_sha256: tok, p_decision: i % 2 ? "accept" : "decline", p_note: null })));
    expect(mixed.filter((r) => !r.ok).every((r) => !r.ok && r.code === "P0409")).toBe(true);                         // a decline after acceptance is always refused
  });

  it("parallel handoff workers never receive the same handoff, and parallel acknowledgements fill one vacancy once", async () => {
    await xs[0]!.R("set_rec_adapter", A(U.principal, { p_adapter_key: "employees.m13", p_status: "available", p_note: "synthetic" }));
    const req = await a.requisition({ headcount: 6 }); const post = await a.posting(req, { vacancies: 6 });
    const hires: Awaited<ReturnType<typeof a.fullHire>>[] = [];
    for (let i = 0; i < 6; i++) hires.push(await a.fullHire({ req, posting: post }));
    const claims = await settle(xs.map((x, i) => x.R<{ handoffs: { handoff_id: string; payload_sha256: string }[] }>("claim_rec_handoffs", { p_tenant_id: TA, p_worker: `worker-${i}`, p_limit: 3, p_lease_seconds: 120 })));
    const got = claims.flatMap((c) => (c.ok ? c.v.handoffs : []));
    expect(got.length).toBe(6); expect(new Set(got.map((h) => h.handoff_id)).size).toBe(6);                         // each handoff delivered to exactly one worker
    const h0 = got.find((h) => h.handoff_id === hires[0]!.handoff)!;
    const acks = await settle(xs.map((x) => x.R<{ replayed: boolean }>("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: hires[0]!.handoff, p_m13_employee_ref: "EMP-CONC-1", p_payload_sha256: h0.payload_sha256 })));
    expect(acks.every((r) => r.ok)).toBe(true); expect(acks.filter((r) => r.ok && !r.v.replayed).length).toBe(1);
    expect((await xs[0]!.q<{ filled_count: number }>(`select filled_count from public.rec_requisitions where id = $1`, [req]))[0]!.filled_count).toBe(1);
    const other = got.find((h) => h.handoff_id === hires[1]!.handoff)!;
    const dup = await settle(xs.slice(0, 4).map((x, i) => x.R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: hires[1]!.handoff, p_m13_employee_ref: i % 2 ? "EMP-CONC-2" : "EMP-CONC-3", p_payload_sha256: other.payload_sha256 })));
    expect(dup.filter((r) => r.ok).length).toBeGreaterThanOrEqual(1);
    expect((await xs[0]!.q<{ n: number }>(`select count(distinct m13_employee_ref)::int n from public.rec_onboarding_handoffs where id = $1`, [hires[1]!.handoff]))[0]!.n).toBe(1);   // never two different employees for one handoff
    expect((await xs[0]!.q<{ filled_count: number }>(`select filled_count from public.rec_requisitions where id = $1`, [req]))[0]!.filled_count).toBe(2);
  });

  it("parallel outbox workers never claim the same message", async () => {
    await xs[0]!.R("set_rec_adapter", A(U.principal, { p_adapter_key: "comms.m18", p_status: "available", p_note: "synthetic" }));
    const req = await a.requisition(); const post = await a.posting(req);
    for (let i = 0; i < 10; i++) await a.apply(post, await a.candidate());
    const claims = await settle(xs.map((x, i) => x.R<{ messages: { message_id: string }[] }>("claim_rec_outbox", { p_tenant_id: TA, p_worker: `m18-${i}`, p_limit: 4, p_lease_seconds: 60 })));
    const ids = claims.flatMap((c) => (c.ok ? c.v.messages.map((m) => m.message_id) : []));
    expect(ids.length).toBeGreaterThanOrEqual(10); expect(new Set(ids).size).toBe(ids.length);
  });

  it("parallel retention runs anonymise each candidate once and stay consistent", async () => {
    const cands: string[] = []; for (let i = 0; i < 5; i++) cands.push(await a.candidate());
    await xs[0]!.q(`update public.rec_candidates set retention_until = current_date - 1 where id = any($1)`, [cands]);
    const res = await settle(xs.slice(0, 4).map((x) => x.R<{ eligible: number }>("run_rec_retention", A(U.principal, { p_dry_run: false }))));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(res.reduce((s, r) => s + (r.ok ? r.v.eligible : 0), 0)).toBeGreaterThanOrEqual(5);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.rec_candidates where id = any($1) and status = 'anonymised'`, [cands]))[0]!.n).toBe(5);
    expect(hex(1)).toHaveLength(64);
  });
});
