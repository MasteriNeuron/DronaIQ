import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { RpcError } from "@/lib/db/rpc";
import { TA, U, at, seedOrg, markRow, submitMarks, verifyMarks, type Exec, type Fx } from "./m9fixture";

/**
 * REAL multi-connection PostgreSQL concurrency tests for Module 9 (Slices 3, 4, 5 and 6).
 * Runs only when M9_PG_URL names a LOCAL, disposable server, e.g.  M9_PG_URL=postgres://postgres@127.0.0.1:54329/postgres
 * Every worker below is its own server backend (its own pg connection and transaction), so these are genuine races,
 * unlike the single-connection PGlite suites. Without M9_PG_URL the suite is skipped and nothing here counts as evidence.
 */
type Db = Awaited<ReturnType<typeof createRealDb>>;
type Client = Awaited<ReturnType<Db["conn"]>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const jsonish = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v);
function rpcOn(c: Client) {
  return async <T = Json>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const keys = Object.keys(args);
    const sql = `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    try {
      const res = await c.query(sql, keys.map((k) => jsonish(args[k])));
      const rows = res.rows as Json[];
      return (rows.length === 1 && Object.keys(rows[0]!).length === 1 && Object.keys(rows[0]!)[0] === fn ? rows[0]![fn] : rows) as T;
    } catch (e) {
      const err = e as { code?: string; message: string };
      throw new RpcError(fn, err.code, err.message);
    }
  };
}
const codeOf = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? (r.reason instanceof RpcError ? r.reason.code ?? "?" : "ERR") : "ok");

describe.runIf(pgEnabled)("Module 9 concurrency on real PostgreSQL (separate connections)", () => {
  let real: Db, admin: Client, workers: Client[], W: ReturnType<typeof rpcOn>[], f: Fx, x: Exec;
  const N = 8;
  const par = <T>(fn: (i: number, R: ReturnType<typeof rpcOn>) => Promise<T>, n = N) => Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i, W[i % W.length]!)));
  const q = async <T = Json>(sql: string, p: unknown[] = []) => (await admin.query(sql, p)).rows as T[];

  beforeAll(async () => {
    real = await createRealDb();
    admin = await real.conn();
    workers = [];
    for (let i = 0; i < N; i++) { const c = await real.conn(); await c.query("set role service_role"); workers.push(c); }
    W = workers.map(rpcOn);
    x = { q: (sql, p) => q(sql, p) as never, R: (fn, args) => W[0]!(fn, args) as never };
    f = await seedOrg(x, { students: 14 });
  }, 300_000);
  afterAll(async () => { await real?.drop(); }, 60_000);

  // ---- Slice 4: registration and roll numbers ------------------------------------------------
  it("8 parallel registrations of distinct students get 8 distinct, gap-free-or-gapped but never duplicate roll numbers", async () => {
    const res = await par((i, R) => R<{ roll_number: string }>("register_exam_candidate", { p_tenant_id: TA, p_actor_user_id: U.admin, p_term_id: f.term, p_student_id: f.stu[i] }));
    expect(res.map(codeOf)).toEqual(Array(N).fill("ok"));
    const rolls = await q<{ roll_number: string }>(`select roll_number from public.exam_candidate_registrations where exam_term_id=$1`, [f.term]);
    expect(rolls.length).toBe(N);
    expect(new Set(rolls.map((r) => r.roll_number)).size).toBe(N);
  });
  it("8 parallel registrations of the SAME student create exactly one live registration; the rest replay", async () => {
    const res = await par((_, R) => R<{ registration_id: string; replayed: boolean }>("register_exam_candidate", { p_tenant_id: TA, p_actor_user_id: U.admin, p_term_id: f.term, p_student_id: f.stu[9] }));
    expect(res.map(codeOf)).toEqual(Array(N).fill("ok"));
    const ids = new Set(res.map((r) => (r as PromiseFulfilledResult<{ registration_id: string }>).value.registration_id));
    expect(ids.size).toBe(1);
    expect((await q(`select 1 from public.exam_candidate_registrations where student_id=$1 and exam_term_id=$2 and status in ('registered','confirmed')`, [f.stu[9], f.term])).length).toBe(1);
  });

  // ---- Slice 3: allocation, seating, invigilation --------------------------------------------
  it("parallel candidate allocation never duplicates a sitting row", async () => {
    const ids = f.stu.slice(0, N);
    const res = await par((_, R) => R("allocate_exam_candidates", { p_tenant_id: TA, p_session_id: f.ses.mat, p_actor_user_id: U.admin, p_student_ids: ids }));
    expect(res.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(res.map(codeOf))).toBe(true);
    const rows = await q<{ student_id: string }>(`select student_id from public.exam_session_candidates where session_id=$1 and status='active'`, [f.ses.mat]);
    expect(rows.length).toBe(new Set(rows.map((r) => r.student_id)).size);
    expect(rows.length).toBe(N);
    await W[0]!("allocate_exam_candidates", { p_tenant_id: TA, p_session_id: f.ses.sci, p_actor_user_id: U.admin, p_student_ids: ids });
    expect((await W[0]!<{ status: string }>("publish_exam_sessions", { p_tenant_id: TA, p_term_id: f.term, p_actor_user_id: U.principal })).status).toBe("published");
  });
  it("parallel seating-plan generation yields unique versions and at most one draft; parallel publish publishes exactly one plan", async () => {
    const venue = (await W[0]!<{ venue_id: string }>("upsert_exam_venue", { p_tenant_id: TA, p_actor_user_id: U.principal, p_code: "HALL1", p_name: "Main Hall", p_capacity: 30, p_seat_columns: 5, p_accessible_seats: 2 })).venue_id;
    await W[0]!("assign_exam_room", { p_tenant_id: TA, p_session_id: f.ses.mat, p_venue_id: venue, p_actor_user_id: U.principal });
    const gen = await par((_, R) => R<{ plan_id: string }>("generate_exam_seating_plan", { p_tenant_id: TA, p_session_id: f.ses.mat, p_actor_user_id: U.admin, p_strategy: "sequential" }), 6);
    expect(gen.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(gen.map(codeOf))).toBe(true);
    const plans = await q<{ version: number; status: string }>(`select version, status from public.exam_seating_plans where session_id=$1 order by version`, [f.ses.mat]);
    expect(plans.length).toBeGreaterThanOrEqual(1);
    expect(new Set(plans.map((p) => p.version)).size).toBe(plans.length);
    expect(plans.filter((p) => p.status === "draft").length).toBeLessThanOrEqual(1);
    const draft = (await q<{ id: string }>(`select id from public.exam_seating_plans where session_id=$1 and status='draft'`, [f.ses.mat]))[0]!.id;
    const pub = await par((_, R) => R("publish_exam_seating_plan", { p_tenant_id: TA, p_plan_id: draft, p_actor_user_id: U.principal }), 4);
    expect(pub.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(pub.map(codeOf))).toBe(true);
    expect((await q(`select 1 from public.exam_seating_plans where session_id=$1 and status='published'`, [f.ses.mat])).length).toBe(1);
    expect((await q(`select seat_no from public.exam_seat_allocations where plan_id=$1`, [draft])).length).toBe(N);
    expect((await q(`select seat_no, count(*) n from public.exam_seat_allocations where plan_id=$1 group by 1 having count(*) > 1`, [draft])).length).toBe(0);
    (f as Fx & { venue?: string }).venue = venue;
  });
  it("parallel invigilator assignment of one staff member creates exactly one live duty", async () => {
    const staff = (await q<{ id: string }>(`insert into public.staff_profiles (tenant_id, employee_code, full_name) values ($1,'T2','Teacher Two') returning id`, [TA]))[0]!.id;
    const venue = (f as Fx & { venue?: string }).venue!;
    const res = await par((_, R) => R("assign_exam_invigilator", { p_tenant_id: TA, p_session_id: f.ses.mat, p_venue_id: venue, p_staff_id: staff, p_actor_user_id: U.admin, p_role: "invigilator" }), 6);
    expect(res.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(res.map(codeOf))).toBe(true);
    expect((await q(`select 1 from public.exam_invigilation_duties where session_id=$1 and staff_id=$2 and status in ('assigned','confirmed')`, [f.ses.mat, staff])).length).toBe(1);
  });

  // ---- Slice 6: attendance, marks, re-evaluation ----------------------------------------------
  it("parallel attendance marking of the same candidates leaves exactly one row per candidate", async () => {
    const rows = JSON.stringify(f.stu.slice(0, N).map((s) => ({ student_id: s, status: "present" })));
    const res = await par((_, R) => R("mark_exam_attendance", { p_tenant_id: TA, p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_rows: rows, p_reason: null }));
    expect(res.map(codeOf)).toEqual(Array(N).fill("ok"));
    expect((await q(`select 1 from public.exam_attendance where session_id=$1`, [f.ses.mat])).length).toBe(N);
    expect((await q(`select 1 from public.exam_attendance_events where tenant_id=$1`, [TA])).length).toBe(N);
  });
  it("parallel submissions with one idempotency key apply once; the rest replay", async () => {
    const rows = f.stu.slice(0, 4).map((s, i) => markRow(s, f.sec, 50 + i, 10));
    const res = await par((_, R) => R<{ status: string }>("submit_exam_marks", { p_tenant_id: TA, p_schedule_id: f.sched.mat, p_actor_user_id: U.t1, p_actor_staff_id: f.staff, p_idempotency_key: "conc-marks-0001", p_rows: JSON.stringify(rows) }));
    expect(res.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(res.map(codeOf))).toBe(true);
    expect((await q(`select 1 from public.exam_marks where exam_schedule_id=$1`, [f.sched.mat])).length).toBe(4);
    expect((await q<{ version: number }>(`select version from public.exam_marks where exam_schedule_id=$1`, [f.sched.mat])).every((m) => m.version === 1)).toBe(true);
    expect((await q(`select 1 from public.exam_marks_history where tenant_id=$1`, [TA])).length).toBe(4);
  });
  it("parallel re-evaluation requests cannot exceed the per-student limit", async () => {
    await verifyMarks(x, f.sched.mat);
    await W[0]!("set_exam_reevaluation_policy", { p_tenant_id: TA, p_actor_user_id: U.admin, p_term_id: f.term, p_opens_at: new Date(Date.now() - 86400000).toISOString(), p_closes_at: new Date(Date.now() + 86400000 * 30).toISOString(), p_max: 1, p_kinds: ["retotal", "reevaluation", "script_verification"], p_fee_required: false });
    const kinds = ["retotal", "reevaluation", "script_verification", "retotal", "reevaluation", "script_verification"];
    const res = await par((i, R) => R("request_exam_reevaluation", { p_tenant_id: TA, p_actor_user_id: U.admin, p_schedule_id: f.sched.mat, p_student_id: f.stu[0], p_kind: kinds[i], p_reason: "Concurrent request attempt", p_fee_reference: null, p_as_candidate: false }), 6);
    const codes = res.map(codeOf);
    expect(codes.filter((c) => c === "ok").length, JSON.stringify(codes)).toBeGreaterThanOrEqual(1);
    expect((await q(`select 1 from public.exam_reevaluation_requests where student_id=$1 and status in ('requested','accepted','evaluated')`, [f.stu[0]])).length, JSON.stringify(codes)).toBe(1);
    expect(codes.every((c) => c === "ok" || c === "P0422" || c === "P0409"), JSON.stringify(codes)).toBe(true);
  });

  // ---- Slice 5: question bank and papers -----------------------------------------------------
  const mcq = (i: number) => ({ question_type: "mcq", marks: 2, negative_marks: 0, difficulty: ["easy", "medium", "hard"][i % 3], bloom_level: "apply", language: "en", source: { kind: "original" }, tags: ["conc"], outcome_ids: [],
    explanation: "Because it is.", body: { text: `Choose the correct statement number ${i} about ratios` }, options: [{ key: "A", text: "first" }, { key: "B", text: "second" }, { key: "C", text: "third" }], answer: { keys: ["B"] } });
  let pool: string[] = [];
  it("parallel question creation yields unique system codes", async () => {
    const res = await par((i, R) => R<{ code: string; version_id: string }>("create_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_subject_id: f.sub.sci, p_class_id: f.cls, p_topic_id: null, p_subtopic: null, p_payload: mcq(i) }), 12);
    expect(res.map(codeOf), JSON.stringify(res.map(codeOf))).toEqual(Array(12).fill("ok"));
    const vals = res.map((r) => (r as PromiseFulfilledResult<{ code: string; version_id: string }>).value);
    expect(new Set(vals.map((v) => v.code)).size).toBe(12);
    pool = vals.map((v) => v.version_id);
  });
  it("two approvers racing on one question version produce exactly one approval", async () => {
    const v = pool[0]!;
    await W[0]!("submit_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.t1, p_version_id: v });
    await W[0]!("review_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.admin, p_version_id: v, p_decision: "recommend", p_note: "Checked against the textbook" });
    const res = await Promise.allSettled([U.principal, U.principal2].map((u, i) => W[i]!("approve_exam_question_version", { p_tenant_id: TA, p_actor_user_id: u, p_version_id: v, p_decision: "approve", p_note: "Approved for the bank" })));
    expect(res.map(codeOf).filter((c) => c === "ok").length, JSON.stringify(res.map(codeOf))).toBeGreaterThanOrEqual(1);
    expect(res.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(res.map(codeOf))).toBe(true);
    expect((await q<{ status: string }>(`select status from public.exam_question_versions where id=$1`, [v]))[0]!.status).toBe("approved");
  });
  it("parallel paper generation and publication keep one live revision and publish exactly once", async () => {
    for (const v of pool.slice(1)) {
      await W[0]!("submit_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.t1, p_version_id: v });
      await W[0]!("review_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.admin, p_version_id: v, p_decision: "recommend", p_note: "Checked against the textbook" });
      await W[0]!("approve_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.principal, p_version_id: v, p_decision: "approve", p_note: "Approved for the bank" });
    }
    const cfg = { total_marks: 10, duration_minutes: 30, negative_marking: { mode: "none" }, partial_credit: { msq: "none", match_following: "none" }, sections: [{ code: "A", title: "Section A", marks: 10, slots: [{ question_type: "mcq", count: 5, marks_each: 2 }] }] };
    await q(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, weightage_pct, is_mandatory) values ($1,$2,'TH','Theory','theory',10,100,true)`, [TA, f.sched.sci]);
    const bp = await W[0]!<{ version_id: string }>("create_exam_blueprint", { p_tenant_id: TA, p_actor_user_id: U.admin, p_code: "CONC-BP", p_name: "Concurrency blueprint", p_subject_id: f.sub.sci, p_class_id: f.cls, p_config: cfg });
    await W[0]!("submit_exam_blueprint_version", { p_tenant_id: TA, p_actor_user_id: U.admin, p_version_id: bp.version_id });
    await W[0]!("decide_exam_blueprint_version", { p_tenant_id: TA, p_actor_user_id: U.principal, p_version_id: bp.version_id, p_decision: "approve", p_note: "Reviewed the blueprint" });
    const gen = await par((_, R) => R<{ revision_id: string }>("generate_exam_paper", { p_tenant_id: TA, p_actor_user_id: U.admin, p_schedule_id: f.sched.sci, p_blueprint_version_id: bp.version_id, p_sets: 1, p_seed: null, p_allow_overlap: false, p_title: null, p_idempotency_key: null, p_reason: null }), 6);
    const codes = gen.map(codeOf);
    expect(codes.every((c) => c === "ok" || c === "P0409"), JSON.stringify(codes)).toBe(true);
    expect(codes.filter((c) => c === "ok").length).toBeGreaterThanOrEqual(1);
    const revs = await q<{ id: string; revision: number; status: string }>(`select r.id, r.revision, r.status from public.exam_paper_revisions r join public.exam_papers p on p.id=r.paper_id where p.exam_schedule_id=$1 order by r.revision`, [f.sched.sci]);
    expect(new Set(revs.map((r) => r.revision)).size).toBe(revs.length);
    expect(revs.filter((r) => ["draft", "generated"].includes(r.status)).length, JSON.stringify(revs)).toBeLessThanOrEqual(1);
    const target = revs[revs.length - 1]!.id;
    await W[0]!("approve_exam_paper_revision", { p_tenant_id: TA, p_actor_user_id: U.principal2, p_revision_id: target });
    const pub = await par((_, R) => R("publish_exam_paper_revision", { p_tenant_id: TA, p_actor_user_id: U.principal2, p_revision_id: target, p_reason: null }), 6);
    expect(pub.map(codeOf).every((c) => c === "ok" || c === "P0409"), JSON.stringify(pub.map(codeOf))).toBe(true);
    expect((await q(`select 1 from public.exam_paper_revisions r join public.exam_papers p on p.id=r.paper_id where p.exam_schedule_id=$1 and r.status='published'`, [f.sched.sci])).length).toBe(1);
  });

  // ---- Slice 6: outbox, adapters, consumers --------------------------------------------------
  it("parallel workers claim disjoint adapter requests (SKIP LOCKED) and every request is claimed once", async () => {
    await W[0]!("set_exam_adapter", { p_tenant_id: TA, p_actor_user_id: U.principal, p_adapter_code: "documents.m25", p_status: "available", p_contract_version: "1.0.0" });
    const entity = (await q<{ id: string }>(`select id from public.exam_paper_revisions limit 1`))[0]!.id;
    for (let i = 0; i < 20; i++) await W[0]!("enqueue_exam_adapter_request", { p_tenant_id: TA, p_actor_user_id: U.principal, p_adapter_code: "documents.m25", p_operation: "store_private_artifact", p_entity_type: "paper_revision", p_entity_id: entity, p_payload: { n: i }, p_idempotency_key: `conc-req-${String(i).padStart(4, "0")}` });
    const res = await par((i, R) => R<{ id: string }[]>("claim_exam_adapter_requests", { p_tenant_id: TA, p_adapter_code: "documents.m25", p_worker: `w${i}`, p_limit: 5 }), 6);
    expect(res.map(codeOf)).toEqual(Array(6).fill("ok"));
    const ids = res.flatMap((r) => (r as PromiseFulfilledResult<{ id: string }[]>).value.map((c) => c.id));
    expect(ids.length).toBe(new Set(ids).size);
    expect(ids.length).toBe(20);
    expect((await q(`select 1 from public.exam_adapter_requests where status='in_flight' and attempts=1`)).length).toBe(20);
  });
  it("parallel consumers process each event exactly once", async () => {
    for (let i = 0; i < 20; i++) await q(`select public.emit_domain_event($1,'fee.payment.received',$2::jsonb,$3)`, [TA, JSON.stringify({ student_id: f.stu[i % N] }), `conc-evt-${String(i).padStart(4, "0")}`]);
    let total = 0;
    for (let round = 0; round < 6 && total < 20; round++) {
      const res = await par((_, R) => R<{ processed: number }>("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.conc", p_limit: 10 }), 6);
      expect(res.map(codeOf)).toEqual(Array(6).fill("ok"));
      total += res.reduce((s, r) => s + (r as PromiseFulfilledResult<{ processed: number }>).value.processed, 0);
    }
    expect(total).toBe(20);
    expect((await q(`select 1 from public.exam_event_inbox where handler='exam.conc' and status='processed'`)).length).toBe(20);
    expect((await q(`select source_event_id, registration_id, count(*) n from public.exam_reeval_queue group by 1,2 having count(*) > 1`)).length).toBe(0);
  });
  it("a slow worker does not repeat events that another worker finished after its query started", async () => {
    // The slow worker's query (and snapshot) starts first. It holds the first batch of rows while the fast worker
    // finishes the rest, then reaches those rows with the old snapshot.
    await q(`create function public.test_slow_inbox() returns trigger language plpgsql as $f$
      begin if new.handler = 'exam.race' and current_setting('application_name') = 'slow' then
        perform set_config('application_name', 'slept', false); perform pg_sleep(2); end if; return new; end $f$`);
    await q(`create trigger test_slow_inbox before insert on public.exam_event_inbox for each row execute function public.test_slow_inbox()`);
    const [before] = await q<{ n: number }>(`select count(*)::int n from public.domain_events where tenant_id=$1 and event_type in ('attendance.absent_marked','fee.payment.received','dpdp.erasure.notice')`, [TA]);
    expect(before!.n).toBeGreaterThan(10);
    await workers[0]!.query("set application_name = 'slow'");
    const take = (i: number) => W[i]!<{ processed: number }>("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.race", p_limit: 500 });
    const slow = take(0);
    await new Promise((r) => setTimeout(r, 500));
    const fast = await take(1);
    expect((await slow).processed + fast.processed).toBe(before!.n);
    await q(`drop trigger test_slow_inbox on public.exam_event_inbox`);
  });
  it("parallel queue runners evaluate each queued registration once", async () => {
    const res = await par((_, R) => R<{ evaluated: number; skipped: number }>("run_exam_reeval_queue", { p_tenant_id: TA, p_actor_user_id: U.principal, p_limit: 50 }), 4);
    expect(res.map(codeOf)).toEqual(Array(4).fill("ok"));
    expect((await q(`select 1 from public.exam_reeval_queue where status='pending'`)).length).toBe(0);
  });

  void [at, submitMarks];
});

describe.runIf(!pgEnabled)("Module 9 concurrency on real PostgreSQL", () => {
  it.skip("skipped: set M9_PG_URL to a local, disposable PostgreSQL (127.0.0.1 or localhost) to run the parallel-connection suite", () => undefined);
});
