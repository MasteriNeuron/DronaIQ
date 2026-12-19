import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createExamSchedulingService } from "@/lib/modules/exams/scheduling";
import type { LedgerDb } from "@/lib/modules/exams/ledger";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = { principalA: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1", teacher: "10000000-0000-4000-8000-0000000000d1",
  stu1: "10000000-0000-4000-8000-0000000000e1", stu2: "10000000-0000-4000-8000-0000000000e2", parent1: "10000000-0000-4000-8000-0000000000c1" };

let db: PGlite;
const JSONB_ARGS = new Set(["p_components"]);
const rpc = (): Rpc => { const base = pgliteRpc(db); return { rpc: (fn, a = {}) => base.rpc(fn, Object.fromEntries(Object.entries(a).map(([k, v]) => [k, JSONB_ARGS.has(k) ? JSON.stringify(v) : v]))) }; };
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(rpc(), fn, args); // eslint-disable-line @typescript-eslint/no-explicit-any

interface Org { t: string; cls: string; otherCls: string; session: string; math: string; sci: string; eng: string; secA: string; secB: string; term: string; sMath: string; sSci: string; sEng: string; stu: string[]; staff: string }
let A: Org, B: Org;
const ins = async (sql: string, p: unknown[]) => (await one<{ id: string }>(sql, p)).id;
async function seed(t: string, tag: string): Promise<Org> {
  const session = await ins(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values ($1,'2026-27','2026-04-01','2027-03-31') returning id`, [t]);
  const cls = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [t]);
  const otherCls = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 9','C9') returning id`, [t]);
  const secA = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [t, cls]);
  const secB = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'B') returning id`, [t, cls]);
  const subj = async (n: string, c: string) => ins(`insert into public.subjects (tenant_id, name, code) values ($1,$2,$3) returning id`, [t, n, c]);
  const math = await subj("Maths", "MAT"), sci = await subj("Science", "SCI"), eng = await subj("English", "ENG");
  const staff = await ins(`insert into public.staff_profiles (tenant_id, employee_code, full_name) values ($1,$2,'T') returning id`, [t, `${tag}T`]);
  const stu: string[] = [];
  for (let i = 1; i <= 4; i++) {
    const s = await ins(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,$2,$3,'8') returning id`, [t, `${tag}${i}`, `S${tag}${i}`]);
    await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no, enrollment_status) values ($1,$2,$3,$4,$5,$6,$7)`,
      [t, s, session, cls, i % 2 ? secA : secB, i, i === 4 ? "withdrawn" : "enrolled"]);
    stu.push(s);
  }
  const term = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on) values ($1,$2,'Half yearly','HY','scheduled','2026-09-14','2026-09-30') returning id`, [t, session]);
  const sch = (s: string) => ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id, duration_minutes) values ($1,$2,$3,$4,180) returning id`, [t, term, cls, s]);
  return { t, cls, otherCls, session, math, sci, eng, secA, secB, term, sMath: await sch(math), sSci: await sch(sci), sEng: await sch(eng), stu, staff };
}

// 14 Sep 2026, Asia/Kolkata
const at = (d: number, h: number, m = 0) => `2026-09-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`;
const mk = (o: Org, sched: string, s: string, e: string, batch = "main") => R<{ session_id: string }>("create_exam_session", { p_tenant_id: o.t, p_schedule_id: sched, p_actor_user_id: U.principalA, p_starts_at: s, p_ends_at: e, p_batch_label: batch });
const alloc = (o: Org, sid: string, extra: Record<string, unknown> = {}) => R("allocate_exam_candidates", { p_tenant_id: o.t, p_session_id: sid, p_actor_user_id: U.principalA, ...extra });

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.teacher}', 'teacher', 'active'), ('${TA}', '${U.stu1}', 'student', 'active'), ('${TA}', '${U.stu2}', 'student', 'active');
  `);
  A = await seed(TA, "A"); B = await seed(TB, "B");
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.stu1, A.stu[0]]);
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.stu2, A.stu[1]]);
}, 180_000);

const comps = (extra: Record<string, unknown>[] = []) => [
  { code: "THEORY", name: "Theory", component_type: "theory", max_marks: 80, pass_marks: 26, weightage_pct: 80 },
  { code: "INT", name: "Internal", component_type: "internal", max_marks: 20, pass_marks: 7, weightage_pct: 20 }, ...extra];
const cfg = (o: Org, sched: string, c: unknown[]) => R("configure_exam_components", { p_tenant_id: o.t, p_schedule_id: sched, p_actor_user_id: U.principalA, p_components: c });

describe("configuration and weightage", () => {
  it("stores a valid configuration and reports it valid", async () => {
    const r = await cfg(A, A.sMath, comps());
    expect(r).toMatchObject({ valid: true, component_count: 2, weightage_total: 100, marks_total: 100 });
  });
  it("rejects weightage that breaks the term policy, and stores nothing", async () => {
    const bad = comps().map((c) => ({ ...c, weightage_pct: 40 }));
    expect(await fc(cfg(A, A.sSci, bad))).toBe("P0422");
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_components where exam_schedule_id=$1`, [A.sSci])).n).toBe(0);
    await db.query(`update public.exam_terms set weightage_policy='max_100' where id=$1`, [A.term]);
    expect((await cfg(A, A.sSci, comps().map((c) => ({ ...c, weightage_pct: 40 })))).valid).toBe(true);
    await db.query(`update public.exam_terms set weightage_policy='sum_100' where id=$1`, [A.term]);
    await cfg(A, A.sSci, []);
  });
  it("rejects component marks that do not add up to the examination total, duplicate codes and pass marks above max", async () => {
    expect(await fc(cfg(A, A.sSci, [{ code: "T", name: "T", component_type: "theory", max_marks: 50, weightage_pct: 100 }]))).toBe("P0422");
    expect(await fc(cfg(A, A.sSci, [...comps(), { code: "INT", name: "dup", component_type: "internal", max_marks: 1 }]))).toBe("22023");
    await expect(q(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, pass_marks) values ($1,$2,'X','X','theory',10,11)`, [A.t, A.sSci])).rejects.toMatchObject({ code: "23514" });
  });
  it("flags a subject that the class does not offer once the class has a subject mapping", async () => {
    await db.query(`insert into public.class_subjects (tenant_id, academic_session_id, class_id, subject_id) values ($1,$2,$3,$4)`, [A.t, A.session, A.cls, A.math]);
    const v = await R<{ valid: boolean; errors: { code: string }[] }>("validate_exam_configuration", { p_tenant_id: A.t, p_schedule_id: A.sSci });
    expect(v.errors.map((e) => e.code)).toContain("subject_not_in_class");
    expect((await R<{ valid: boolean }>("validate_exam_configuration", { p_tenant_id: A.t, p_schedule_id: A.sMath })).valid).toBe(true);
    await db.query(`delete from public.class_subjects where tenant_id=$1`, [A.t]);
  });
  it("freezes components and limits once marks exist", async () => {
    await db.query(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, internal_marks, total_marks) values ($1,$2,$3,$4,50,10,60)`, [A.t, A.sEng, A.secA, A.stu[0]]);
    expect(await fc(cfg(A, A.sEng, comps()))).toBe("P0414");
    await expect(q(`update public.exam_schedules set max_theory_marks=90 where id=$1`, [A.sEng])).rejects.toMatchObject({ code: "P0414" });
    await expect(q(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks) values ($1,$2,'Z','Z','theory',10)`, [A.t, A.sEng])).rejects.toMatchObject({ code: "P0414" });
    await db.query(`delete from public.exam_marks where exam_schedule_id=$1`, [A.sEng]).catch(() => undefined);
  });
});

describe("sessions and candidate conflicts", () => {
  let sMath: string, sSci: string; // sSci is assigned in the conflict test below
  it("creates a draft session and validates the window", async () => {
    expect(await fc(mk(A, A.sMath, at(14, 9), at(14, 11)))).toBe("22023");          // shorter than 180 minutes
    expect(await fc(mk(A, A.sMath, at(2, 9), at(2, 12)))).toBe("22023");            // outside the term
    sMath = (await mk(A, A.sMath, at(14, 9), at(14, 12))).session_id;
    expect(await fc(mk(A, A.sMath, at(15, 9), at(15, 12)))).toBe("P0409");          // same batch label twice
    expect((await one<{ status: string; version: number }>(`select status, version from public.exam_sessions where id=$1`, [sMath]))).toEqual({ status: "draft", version: 1 });
    expect((await q(`select 1 from public.exam_session_versions where session_id=$1 and change_kind='created'`, [sMath])).length).toBe(1);
  });
  it("allocates enrolled candidates only (withdrawn students are not on the roster) and is idempotent", async () => {
    const r = await alloc(A, sMath);
    expect(r).toMatchObject({ status: "applied", allocated: 3 });
    expect(await alloc(A, sMath)).toMatchObject({ allocated: 0, already_allocated: 3 });
    expect(await fc(alloc(A, sMath, { p_student_ids: [A.stu[3]] }))).toBe("22023");
  });
  it("reports every overlapping candidate and writes nothing", async () => {
    sSci = (await mk(A, A.sSci, at(14, 11), at(14, 14))).session_id;                 // overlaps 11:00-12:00
    const r = await alloc(A, sSci);
    expect(r.status).toBe("rejected");
    expect(r.conflicts.length).toBe(3);
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_session_candidates where session_id=$1`, [sSci])).n).toBe(0);
  });
  it("the database itself refuses an overlapping allocation made outside the RPC", async () => {
    await expect(q(`insert into public.exam_session_candidates (tenant_id, session_id, student_id, section_id, allocated_by) values ($1,$2,$3,$4,$5)`, [A.t, sSci, A.stu[0], A.secA, U.principalA])).rejects.toMatchObject({ code: "P0409" });
  });
  it("allows a non-overlapping sitting for the same candidates", async () => {
    await R("reschedule_exam_session", { p_tenant_id: A.t, p_session_id: sSci, p_actor_user_id: U.principalA, p_starts_at: at(16, 9), p_ends_at: at(16, 12), p_reason: "clear the clash", p_expected_version: 1 });
    expect(await alloc(A, sSci)).toMatchObject({ status: "applied", allocated: 3 });
  });
  it("removing a candidate keeps the row, needs a reason, and is replay-safe", async () => {
    expect(await fc(R("remove_exam_candidate", { p_tenant_id: A.t, p_session_id: sSci, p_student_id: A.stu[2], p_actor_user_id: U.principalA, p_reason: "no" }))).toBe("22023");
    await R("remove_exam_candidate", { p_tenant_id: A.t, p_session_id: sSci, p_student_id: A.stu[2], p_actor_user_id: U.principalA, p_reason: "Medical exemption approved" });
    expect((await R<{ replayed: boolean }>("remove_exam_candidate", { p_tenant_id: A.t, p_session_id: sSci, p_student_id: A.stu[2], p_actor_user_id: U.principalA, p_reason: "Medical exemption approved" })).replayed).toBe(true);
    expect((await one<{ status: string; removed_reason: string }>(`select status, removed_reason from public.exam_session_candidates where session_id=$1 and student_id=$2`, [sSci, A.stu[2]])).status).toBe("removed");
  });
});

describe("publication, versions, rescheduling and cancellation", () => {
  let sMath: string, sEng: string;
  beforeAll(async () => {
    sMath = (await one<{ id: string }>(`select id from public.exam_sessions where exam_schedule_id=$1`, [A.sMath])).id;
    sEng = (await mk(A, A.sEng, at(18, 9), at(18, 12))).session_id;
  });
  it("blocks publication while any session has no candidates", async () => {
    const r = await R<{ status: string; blockers: { code: string }[] }>("publish_exam_sessions", { p_tenant_id: A.t, p_term_id: A.term, p_actor_user_id: U.principalA });
    expect(r.status).toBe("rejected");
    expect(r.blockers.map((b) => b.code)).toContain("no_candidates");
  });
  it("hides drafts from students and guardians, publishes, then shows only the student's own session", async () => {
    await alloc(A, sEng);
    const stuSees = async (u: string) => (await as(db, { role: "authenticated", userId: u }, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_sessions`))).rows[0]!.n;
    expect(await stuSees(U.stu1)).toBe(0);
    const r = await R<{ status: string; published: number }>("publish_exam_sessions", { p_tenant_id: A.t, p_term_id: A.term, p_actor_user_id: U.principalA });
    expect([r.status, r.published]).toEqual(["published", 3]);
    expect(await stuSees(U.stu1)).toBe(3);                                          // stu1 is a candidate of all three
    expect(await stuSees(U.stu2)).toBe(3);
    expect(await stuSees("10000000-0000-4000-8000-0000000000ff")).toBe(0);           // not a member at all
    const v = await q<{ change_kind: string }>(`select change_kind from public.exam_session_versions where session_id=$1 order by version`, [sMath]);
    expect(v.map((x) => x.change_kind)).toEqual(["created", "published"]);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.schedule.published'`, [A.t])).length).toBe(1);
  });
  it("rescheduling needs the current version, a reason, and refuses to create a clash", async () => {
    const base = { p_tenant_id: A.t, p_session_id: sEng, p_actor_user_id: U.principalA };
    expect(await fc(R("reschedule_exam_session", { ...base, p_starts_at: at(19, 9), p_ends_at: at(19, 12), p_reason: "x", p_expected_version: 2 }))).toBe("22023");
    expect(await fc(R("reschedule_exam_session", { ...base, p_starts_at: at(19, 9), p_ends_at: at(19, 12), p_reason: "Holiday declared", p_expected_version: 7 }))).toBe("P0409");
    const clash = await R<{ status: string }>("reschedule_exam_session", { ...base, p_starts_at: at(14, 10), p_ends_at: at(14, 13), p_reason: "Move earlier", p_expected_version: 2 });
    expect(clash.status).toBe("rejected");
    expect((await one<{ version: number }>(`select version from public.exam_sessions where id=$1`, [sEng])).version).toBe(2);
  });
  it("a published reschedule creates a version with the previous window and emits a change event", async () => {
    const r = await R<{ status: string; version: number }>("reschedule_exam_session", { p_tenant_id: A.t, p_session_id: sEng, p_actor_user_id: U.principalA, p_starts_at: at(19, 9), p_ends_at: at(19, 12), p_reason: "Holiday declared", p_expected_version: 2 });
    expect([r.status, r.version]).toEqual(["applied", 3]);
    const v = await one<{ change_kind: string; prev_starts_at: Date; reason: string }>(`select change_kind, prev_starts_at, reason from public.exam_session_versions where session_id=$1 and version=3`, [sEng]);
    expect(v.change_kind).toBe("rescheduled");
    expect(new Date(v.prev_starts_at).toISOString()).toBe(new Date(at(18, 9)).toISOString());
    expect(v.reason).toBe("Holiday declared");
    const ev = await one<{ payload: { change: string; version: number } }>(`select payload from public.domain_events where tenant_id=$1 and event_type='examination.schedule.changed'`, [A.t]);
    expect(ev.payload).toMatchObject({ change: "rescheduled", version: 3 });
  });
  it("a raw update of the window cannot bypass the clash check", async () => {
    await expect(q(`update public.exam_sessions set starts_at=$1, ends_at=$2 where id=$3`, [at(14, 10), at(14, 13), sEng])).rejects.toMatchObject({ code: "P0409" });
  });
  it("cancellation records the reason, frees the slot, emits an event and replays safely", async () => {
    expect(await fc(R("cancel_exam_session", { p_tenant_id: A.t, p_session_id: sEng, p_actor_user_id: U.principalA, p_reason: "Exam withdrawn", p_expected_version: 1 }))).toBe("P0409");
    const c = await R<{ status: string; version: number }>("cancel_exam_session", { p_tenant_id: A.t, p_session_id: sEng, p_actor_user_id: U.principalA, p_reason: "Exam withdrawn", p_expected_version: 3 });
    expect([c.status, c.version]).toEqual(["cancelled", 4]);
    expect((await R<{ replayed: boolean }>("cancel_exam_session", { p_tenant_id: A.t, p_session_id: sEng, p_actor_user_id: U.principalA, p_reason: "Exam withdrawn", p_expected_version: 3 })).replayed).toBe(true);
    expect(await fc(R("reschedule_exam_session", { p_tenant_id: A.t, p_session_id: sEng, p_actor_user_id: U.principalA, p_starts_at: at(20, 9), p_ends_at: at(20, 12), p_reason: "Try again", p_expected_version: 4 }))).toBe("P0409");
    expect((await q(`select 1 from public.exam_session_versions where session_id=$1`, [sEng])).length).toBe(4);   // created, published, rescheduled, cancelled
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.schedule.changed'`, [A.t])).length).toBe(2);
  });
  it("neither reschedule, cancel nor candidate removal is allowed once marks exist; a locked term blocks scheduling", async () => {
    await db.query(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, internal_marks, total_marks) values ($1,$2,$3,$4,50,10,60)`, [A.t, A.sMath, A.secA, A.stu[0]]);
    expect(await fc(R("reschedule_exam_session", { p_tenant_id: A.t, p_session_id: sMath, p_actor_user_id: U.principalA, p_starts_at: at(21, 9), p_ends_at: at(21, 12), p_reason: "Late change", p_expected_version: 2 }))).toBe("P0414");
    expect(await fc(R("cancel_exam_session", { p_tenant_id: A.t, p_session_id: sMath, p_actor_user_id: U.principalA, p_reason: "Late cancel", p_expected_version: 2 }))).toBe("P0414");
    expect(await fc(R("remove_exam_candidate", { p_tenant_id: A.t, p_session_id: sMath, p_student_id: A.stu[0], p_actor_user_id: U.principalA, p_reason: "Remove after marks" }))).toBe("P0414");
    await db.query(`update public.exam_terms set status='locked' where id=$1`, [A.term]);
    expect(await fc(mk(A, A.sSci, at(25, 9), at(25, 12), "retake"))).toBe("P0414");
    expect(await fc(R("publish_exam_sessions", { p_tenant_id: A.t, p_term_id: A.term, p_actor_user_id: U.principalA }))).toBe("P0414");
    await db.query(`update public.exam_terms set status='scheduled' where id=$1`, [A.term]);
  });
});

describe("service authorisation, RLS and tenant isolation", () => {
  const svc = () => createExamSchedulingService({ rpc: rpc().rpc, from: () => { throw new Error("unused"); } } as unknown as LedgerDb);
  const st = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };
  it("only management may configure and schedule", async () => {
    for (const role of ["teacher", "parent", "student", "accountant", "trustee", "nobody"]) {
      const a = { tenantId: A.t, userId: U.teacher, role };
      expect(await st(svc().configureComponents(a, A.sSci, { components: [] })), role).toBe("403:forbidden");
      expect(await st(svc().createSession(a, { exam_schedule_id: A.sSci, starts_at: at(22, 9), ends_at: at(22, 12) })), role).toBe("403:forbidden");
      expect(await st(svc().cancel(a, A.sSci, { reason: "no reason here", expected_version: 1 })), role).toBe("403:forbidden");
    }
    expect(await st(svc().configureComponents({ tenantId: A.t, userId: U.principalA, role: "admin_staff" }, A.sSci, { components: comps().slice(0, 1).map((c) => ({ ...c, max_marks: 100, pass_marks: 33, weightage_pct: 100 })) }))).toBe("ok");
  });
  it("validates input before the database sees it", async () => {
    const a = { tenantId: A.t, userId: U.principalA, role: "principal" };
    await expect(svc().createSession(a, { exam_schedule_id: A.sSci, starts_at: "not a date", ends_at: at(22, 12) })).rejects.toThrow();
    await expect(svc().reschedule(a, A.sSci, { starts_at: at(22, 12), ends_at: at(22, 9), reason: "backwards", expected_version: 1 })).rejects.toThrow();
  });
  it("cannot reach another tenant's schedule or session", async () => {
    expect(await fc(R("create_exam_session", { p_tenant_id: B.t, p_schedule_id: A.sSci, p_actor_user_id: U.principalB, p_starts_at: at(23, 9), p_ends_at: at(23, 12) }))).toBe("P0404");
    const sid = (await one<{ id: string }>(`select id from public.exam_sessions where tenant_id=$1 limit 1`, [A.t])).id;
    expect(await fc(R("cancel_exam_session", { p_tenant_id: B.t, p_session_id: sid, p_actor_user_id: U.principalB, p_reason: "cross tenant", p_expected_version: 1 }))).toBe("P0404");
  });
  it("enables AND forces RLS, denies client writes, and keeps versions append-only", async () => {
    for (const t of ["exam_components", "exam_sessions", "exam_session_versions", "exam_session_candidates"]) {
      expect(await one(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`), t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect(await denied(as(db, { role: "authenticated", userId: U.principalA }, () => db.query(`delete from public.${t}`))), t).toBe("42501");
    }
    const v = await one<{ id: string }>(`select id from public.exam_session_versions limit 1`);
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`update public.exam_session_versions set reason='x' where id=$1`, [v.id])))).toBe("42501");
    expect(await denied(db.query(`delete from public.exam_session_versions where id=$1`, [v.id]))).toBe("P0414");
  });
  it("other tenants and non-members see none of the scheduling rows", async () => {
    for (const t of ["exam_sessions", "exam_session_candidates", "exam_session_versions", "exam_components"]) {
      const n = async (u: string) => (await as(db, { role: "authenticated", userId: u }, () => db.query<{ n: number }>(`select count(*)::int n from public.${t}`))).rows[0]!.n;
      expect(await n(U.principalA), t).toBeGreaterThan(0);
      expect(await n(U.principalB), `${t} tenant B`).toBe(0);
    }
  });
});
