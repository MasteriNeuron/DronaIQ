import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createExamRegistrationService } from "@/lib/modules/exams/registration";
import type { LedgerDb } from "@/lib/modules/exams/ledger";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = { principal: "10000000-0000-4000-8000-0000000000a1", principal2: "10000000-0000-4000-8000-0000000000a2", admin: "10000000-0000-4000-8000-0000000000a3",
  principalB: "10000000-0000-4000-8000-0000000000b1", t1: "10000000-0000-4000-8000-0000000000d1", stu0: "10000000-0000-4000-8000-0000000000e1", stu1: "10000000-0000-4000-8000-0000000000e2" };

let db: PGlite;
const rpc = (): Rpc => pgliteRpc(db);
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
// the test adapter binds arrays as Postgres arrays; jsonb array arguments are sent as JSON text (the real client JSON-encodes them)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(rpc(), fn, Array.isArray(args.p_subjects) ? { ...args, p_subjects: JSON.stringify(args.p_subjects) } : args);
const ins = async (sql: string, p: unknown[]) => (await one<{ id: string }>(sql, p)).id;
const at = (d: number, h: number) => `2026-09-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00+05:30`;

interface Org { t: string; cls: string; cls9: string; session: string; secA: string; secB: string; sec9: string; term: string; sched: string[]; schedC9: string; ses: string[]; stu: string[] }
let A: Org, B: Org;
let comp: { theory: string; oral: string };

async function seed(t: string, tag: string): Promise<Org> {
  const session = await ins(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values ($1,'2026-27','2026-04-01','2027-03-31') returning id`, [t]);
  const cls = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [t]);
  const cls9 = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 9','C9') returning id`, [t]);
  const secA = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [t, cls]);
  const secB = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'B') returning id`, [t, cls]);
  const sec9 = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [t, cls9]);
  const term = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on) values ($1,$2,'Half Yearly','HY','scheduled','2026-09-14','2026-09-30') returning id`, [t, session]);
  const sched: string[] = [], ses: string[] = [];
  for (const [i, code] of ["MAT", "SCI", "ENG"].entries()) {
    const sub = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,$2,$2) returning id`, [t, code]);
    await db.query(`insert into public.class_subjects (tenant_id, academic_session_id, class_id, subject_id, is_mandatory) values ($1,$2,$3,$4,$5)`, [t, session, cls, sub, i < 2]);
    const sc = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [t, term, cls, sub]);
    sched.push(sc);
    ses.push((await R<{ session_id: string }>("create_exam_session", { p_tenant_id: t, p_schedule_id: sc, p_actor_user_id: U.principal, p_starts_at: at(14 + i * 2, 9), p_ends_at: at(14 + i * 2, 12) })).session_id);
  }
  const his = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,'HIS','HIS') returning id`, [t]);
  const schedC9 = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [t, term, cls9, his]);
  const stu: string[] = [];
  for (let i = 0; i < 11; i++) {
    const s = await ins(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,$2,$3,'8') returning id`, [t, `${tag}${i}`, `Student ${tag}${i}`]);
    if (i <= 8) await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values ($1,$2,$3,$4,$5,$6)`, [t, s, session, cls, i <= 4 ? secA : secB, i + 1]);
    else if (i === 9) await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values ($1,$2,$3,$4,$5,1)`, [t, s, session, cls9, sec9]);
    stu.push(s);
  }
  return { t, cls, cls9, session, secA, secB, sec9, term, sched, schedC9, ses, stu };
}

const reg = (o: Org, i: number, extra: Record<string, unknown> = {}) => R<{ registration_id: string; roll_number: string; replayed: boolean; is_late?: boolean }>("register_exam_candidate", { p_tenant_id: o.t, p_actor_user_id: U.admin, p_term_id: o.term, p_student_id: o.stu[i], ...extra });
const regId = async (i: number) => (await one<{ id: string }>(`select id from public.exam_candidate_registrations where tenant_id=$1 and exam_term_id=$3 and student_id=$2 and status in ('registered','confirmed')`, [A.t, A.stu[i], A.term])).id;
const evalReg = (id: string) => R<{ eligibility_status: string; findings: { rule_code: string; result: string; reason: string; source_module: string; source_ref: string; excepted: boolean }[] }>("evaluate_exam_registration", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id });
const confirm = (id: string) => R<{ status: string; findings?: { rule_code: string }[] }>("confirm_exam_registration", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id });
const rule = (code: string, kind: string, params: Record<string, unknown>, enforcement = "warn", term = A.term, actor = U.principal) =>
  R<{ rule_id: string }>("upsert_exam_eligibility_rule", { p_tenant_id: A.t, p_actor_user_id: actor, p_term_id: term, p_rule_code: code, p_rule_kind: kind, p_params: params, p_enforcement: enforcement });
const enforce = (ruleId: string, actor = U.principal2) => R("enforce_exam_eligibility_rule", { p_tenant_id: A.t, p_actor_user_id: actor, p_rule_id: ruleId, p_policy_reference: "CBSE affiliation bye-law 13 (as circulated 2026)" });
const reqExc = (id: string, code: string, type: string, actor = U.admin) => R<{ exception_id: string }>("request_exam_eligibility_exception", { p_tenant_id: A.t, p_actor_user_id: actor, p_registration_id: id, p_rule_code: code, p_type: type, p_reason: "Documented reason for this candidate", p_supporting_ref: "DOC-2026-114" });
const decide = (id: string, decision: string, actor = U.principal2) => R<{ status: string; previous_status: string; new_status: string; replayed: boolean }>("decide_exam_eligibility_exception", { p_tenant_id: A.t, p_actor_user_id: actor, p_exception_id: id, p_decision: decision, p_reason: "Reviewed the supporting document" });
const withdraw = (id: string, kind = "withdrawn") => R<{ status: string; replayed: boolean }>("withdraw_exam_registration", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_kind: kind, p_reason: "Candidate left the school" });
const alloc = (ses: string, ids?: string[]) => R<{ status: string; allocated: number; excluded: { student_id: string; reason: string }[] }>("allocate_exam_candidates", { p_tenant_id: A.t, p_session_id: ses, p_actor_user_id: U.admin, p_student_ids: ids ?? null });
const latestRun = (id: string) => q<{ rule_code: string; result: string; reason: string; source_module: string; source_ref: string; evaluated_at: string; excepted_by_exception_id: string | null; details: Record<string, unknown> }>(
  `select e.* from public.exam_eligibility_evaluations e join public.exam_candidate_registrations r on r.id=e.registration_id and r.last_run_id=e.run_id where r.id=$1 order by e.rule_code`, [id]);

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'),
      ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'), ('${TA}', '${U.t1}', 'teacher', 'active'),
      ('${TA}', '${U.stu0}', 'student', 'active'), ('${TA}', '${U.stu1}', 'student', 'active');
  `);
  A = await seed(TA, "A"); B = await seed(TB, "B");
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.stu0, A.stu[0]]);
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.stu1, A.stu[1]]);
  comp = {
    theory: await ins(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, weightage_pct, is_mandatory) values ($1,$2,'TH','Theory','theory',80,80,true) returning id`, [A.t, A.sched[0]]),
    oral: await ins(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, weightage_pct, is_mandatory) values ($1,$2,'OR','Oral','oral',20,20,false) returning id`, [A.t, A.sched[0]]),
  };
}, 240_000);

describe("candidate registration", () => {
  it("registers with the class's mandatory subjects only, assigns a roll number and logs history", async () => {
    const r = await reg(A, 0);
    expect(r).toMatchObject({ replayed: false, roll_number: "HY-0001" });
    const subs = await q<{ code: string }>(`select s.code from public.exam_registration_subjects rs join public.exam_schedules es on es.id=rs.exam_schedule_id join public.subjects s on s.id=es.subject_id where rs.registration_id=$1 order by 1`, [r.registration_id]);
    expect(subs.map((s) => s.code)).toEqual(["MAT", "SCI"]);
    expect((await q<{ event_kind: string }>(`select event_kind from public.exam_registration_events where registration_id=$1`, [r.registration_id])).map((e) => e.event_kind)).toEqual(["registered"]);
  });
  it("is idempotent and never creates a second live registration", async () => {
    const first = await regId(0);
    expect(await reg(A, 0)).toMatchObject({ replayed: true, registration_id: first, roll_number: "HY-0001" });
    expect(await fc(q(`insert into public.exam_candidate_registrations (tenant_id, exam_term_id, student_id, enrollment_id, academic_session_id, class_id, section_id, roll_number, registered_by, updated_by)
      select tenant_id, exam_term_id, student_id, enrollment_id, academic_session_id, class_id, section_id, 'HY-9999', registered_by, updated_by from public.exam_candidate_registrations where id=$1`, [first]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("23505");
  });
  it("refuses a student with no valid enrolment, a transferred student and a missing student", async () => {
    expect(await fc(reg(A, 10))).toBe("22023");
    await db.query(`update public.student_enrollments set enrollment_status='transferred' where student_id=$1`, [A.stu[7]]);
    expect(await fc(reg(A, 7))).toBe("22023");
    await db.query(`update public.student_enrollments set enrollment_status='enrolled' where student_id=$1`, [A.stu[7]]);
    expect(await fc(R("register_exam_candidate", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_term_id: A.term, p_student_id: "00000000-0000-4000-8000-000000000999" }))).toBe("P0404");
  });
  it("refuses subject mismatches: another class's paper, a duplicate, a foreign or incomplete component set, and no mandatory default", async () => {
    expect(await fc(reg(A, 1, { p_subjects: [{ exam_schedule_id: A.schedC9 }] }))).toBe("22023");
    expect(await fc(reg(A, 1, { p_subjects: [{ exam_schedule_id: A.sched[0] }, { exam_schedule_id: A.sched[0] }] }))).toBe("22023");
    expect(await fc(reg(A, 1, { p_subjects: [{ exam_schedule_id: A.sched[0], component_ids: ["00000000-0000-4000-8000-000000000777"] }] }))).toBe("22023");
    expect(await fc(reg(A, 1, { p_subjects: [{ exam_schedule_id: A.sched[0], component_ids: [comp.oral] }] }))).toBe("22023");   // theory is mandatory
    expect(await fc(reg(A, 9))).toBe("22023");   // Class 9 has no mandatory subjects: nothing is assumed
    expect((await q(`select 1 from public.exam_candidate_registrations where student_id=$1`, [A.stu[1]])).length).toBe(0);
  });
  it("allows different subject and component combinations per candidate", async () => {
    await reg(A, 1, { p_subjects: [{ exam_schedule_id: A.sched[0] }, { exam_schedule_id: A.sched[1] }, { exam_schedule_id: A.sched[2] }] });
    await reg(A, 2);
    await reg(A, 3, { p_subjects: [{ exam_schedule_id: A.sched[0], component_ids: [comp.theory] }, { exam_schedule_id: A.sched[1] }] });
    const n = async (i: number) => (await one<{ n: number }>(`select count(*)::int n from public.exam_registration_subjects where registration_id=$1`, [await regId(i)])).n;
    expect([await n(1), await n(2), await n(3)]).toEqual([3, 2, 2]);
    expect((await one<{ c: string[] }>(`select component_ids::text[] c from public.exam_registration_subjects where registration_id=$1 and exam_schedule_id=$2`, [await regId(3), A.sched[0]])).c).toEqual([comp.theory]);
  });
  it("marks a registration after the window as late and holds it until a late-registration exception is approved", async () => {
    await R("set_exam_registration_policy", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_term_id: A.term, p_registration_closes_at: "2026-01-01T00:00:00+05:30", p_require_registration: false, p_admit_card_instructions: "Bring this card and a photo ID." });
    const r = await reg(A, 7);
    expect(r.is_late).toBe(true);
    const id = r.registration_id;
    expect((await evalReg(id)).eligibility_status).toBe("ineligible");
    expect((await confirm(id)).status).toBe("blocked");
    expect((await one<{ status: string }>(`select status from public.exam_candidate_registrations where id=$1`, [id])).status).toBe("registered");   // not removed
    const x = await reqExc(id, "LATE_REGISTRATION", "late_registration");
    expect(await decide(x.exception_id, "approved")).toMatchObject({ status: "approved", previous_status: "ineligible", new_status: "excepted" });
    expect((await confirm(id)).status).toBe("confirmed");
    await R("set_exam_registration_policy", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_term_id: A.term, p_registration_closes_at: null, p_require_registration: false, p_admit_card_instructions: "Bring this card and a photo ID." });
  });
  it("populates the roster from enrolments, skipping and reporting a class with no mandatory subjects", async () => {
    const a = await R<{ registered: number; already_registered: number; skipped: unknown[] }>("populate_exam_registrations", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_term_id: A.term, p_section_ids: [A.secA] });
    expect(a).toMatchObject({ registered: 1, already_registered: 4, skipped: [] });   // stu4 is new; stu0..3 already registered
    const b = await R<{ registered: number; skipped: { student_id: string; reason: string }[] }>("populate_exam_registrations", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_term_id: A.term, p_section_ids: [A.sec9] });
    expect(b.registered).toBe(0);
    expect(b.skipped).toHaveLength(1);
    expect(b.skipped[0]!.student_id).toBe(A.stu[9]);
  });
  it("gives every registration a distinct roll number", async () => {
    const rows = await q<{ roll_number: string }>(`select roll_number from public.exam_candidate_registrations where tenant_id=$1 and status in ('registered','confirmed')`, [A.t]);
    expect(new Set(rows.map((r) => r.roll_number)).size).toBe(rows.length);
    expect(rows.every((r) => /^HY-\d{4}$/.test(r.roll_number))).toBe(true);
  });
});

describe("eligibility engine", () => {
  it("enforces nothing by default and records every check with rule, result, reason, source and timestamp", async () => {
    const id = await regId(0);
    const out = await evalReg(id);
    expect(out.eligibility_status).toBe("eligible");
    const rows = await latestRun(id);
    expect(rows.map((r) => r.rule_code)).toEqual(["ENROLMENT", "SUBJECTS"]);   // no attendance or fee rule exists until configured
    for (const r of rows) { expect(r.result).toBe("pass"); expect(r.reason && r.source_module && r.source_ref && r.evaluated_at).toBeTruthy(); }
    expect((await confirm(id)).status).toBe("confirmed");
    expect((await q<{ event_kind: string }>(`select event_kind from public.exam_registration_events where registration_id=$1 order by seq`, [id])).map((e) => e.event_kind)).toEqual(["registered", "eligibility_changed", "status_confirmed"]);
  });
  it("a configured attendance rule only warns until a second person verifies it against a policy reference", async () => {
    const sA = await q<{ id: string }>(`select id from public.sections where tenant_id=$1 and name='A' and class_id=$2`, [A.t, A.cls]);
    for (let d = 1; d <= 10; d++) {
      const s = await ins(`insert into public.attendance_sessions (tenant_id, academic_session_id, section_id, attendance_date, mode, period_no, status) values ($1,$2,$3,$4,'daily',0,'submitted') returning id`, [A.t, A.session, sA[0]!.id, `2026-06-${String(d).padStart(2, "0")}`]);
      await db.query(`insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status) values ($1,$2,$3,$4), ($1,$2,$5,'present')`, [A.t, s, A.stu[1], d <= 6 ? "present" : "absent", A.stu[2]]);
    }
    expect(await fc(q(`insert into public.exam_eligibility_rules (tenant_id, exam_term_id, rule_code, rule_kind, enforcement, created_by, updated_by) values ($1,$2,'BAD','attendance','block',$3,$3)`, [A.t, A.term, U.principal]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("23514");
    expect(await fc(rule("ATT", "attendance", { min_pct: 75 }, "block"))).toBe("22023");   // authored as off or warn only
    expect(await fc(rule("ATT", "attendance", { min_pct: 175 }))).toBe("22023");
    const { rule_id } = await rule("ATT", "attendance", { min_pct: 75 });
    const warn = await evalReg(await regId(1));
    expect(warn.eligibility_status).toBe("eligible");   // warn does not block
    expect(warn.findings.find((f) => f.rule_code === "ATT")).toMatchObject({ result: "warn", source_module: "attendance" });
    expect(await fc(enforce(rule_id, U.principal))).toBe("42501");   // the editor cannot verify their own rule
    expect(await enforce(rule_id)).toMatchObject({ status: "applied" });
    expect(await one(`select enforcement, verified_by, policy_reference from public.exam_eligibility_rules where id=$1`, [rule_id])).toMatchObject({ enforcement: "block", verified_by: U.principal2 });
  });
  it("a verified attendance rule blocks confirmation but never removes the candidate, and reports why", async () => {
    const id = await regId(1);
    const out = await evalReg(id);
    expect(out.eligibility_status).toBe("ineligible");
    const f = out.findings.find((x) => x.rule_code === "ATT")!;
    expect(f).toMatchObject({ result: "fail", source_module: "attendance", excepted: false });
    expect(f.reason).toContain("60");
    const c = await confirm(id);
    expect(c).toMatchObject({ status: "blocked" });
    expect(c.findings!.map((x) => x.rule_code)).toContain("ATT");
    expect((await one<{ status: string }>(`select status from public.exam_candidate_registrations where id=$1`, [id])).status).toBe("registered");
    expect((await evalReg(await regId(2))).eligibility_status).toBe("eligible");   // 100%
    const none = await evalReg(await regId(3));   // no attendance records: stated, not silently passed
    expect(none.eligibility_status).toBe("ineligible");
    expect(none.findings.find((x) => x.rule_code === "ATT")!.reason).toContain("no attendance records");
  });
  it("editing a verified rule clears the verification and drops it back to warn", async () => {
    await rule("ATT", "attendance", { min_pct: 80 });
    expect(await one(`select enforcement, verified_by, policy_reference from public.exam_eligibility_rules where rule_code='ATT' and tenant_id=$1`, [A.t])).toMatchObject({ enforcement: "warn", verified_by: null, policy_reference: null });
    expect((await evalReg(await regId(1))).eligibility_status).toBe("eligible");
  });
  it("a fee rule is configurable, uses the fees module's balance and is not universal", async () => {
    await ins(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise) values ($1,$2,'INV-1','Q1','2026-06-01',500000) returning id`, [A.t, A.stu[3]]);
    expect((await latestRun(await regId(3))).some((r) => r.rule_code === "FEE1")).toBe(false);
    const { rule_id } = await rule("FEE1", "fee", { max_outstanding_paise: 0 });
    await enforce(rule_id);
    const out = await evalReg(await regId(3));
    expect(out.findings.find((f) => f.rule_code === "FEE1")).toMatchObject({ result: "fail", source_module: "fees" });
    expect((await latestRun(await regId(3))).find((r) => r.rule_code === "FEE1")!.details).toMatchObject({ outstanding_paise: 500000 });
    expect((await evalReg(await regId(2))).findings.find((f) => f.rule_code === "FEE1")).toBeUndefined();   // nothing owed: passes
    await rule("FEE1", "fee", { max_outstanding_paise: 0 }, "off");
    expect((await evalReg(await regId(3))).findings.find((f) => f.rule_code === "FEE1")).toBeUndefined();
  });
  it("validates rule parameters and supports prior-examination and approval rules", async () => {
    expect(await fc(rule("PRIOR", "prior_exam", { required_term_id: A.term }))).toBe("22023");   // cannot require itself
    expect(await fc(rule("lower", "fee", {}))).toBe("23514");
    expect(await fc(rule("ENROLMENT", "fee", {}))).toBe("23514");   // built-in checks cannot be shadowed
    const t2 = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status) values ($1,$2,'Unit Test','UT','scheduled') returning id`, [A.t, A.session]);
    const sc2 = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,(select subject_id from public.exam_schedules where id=$4)) returning id`, [A.t, t2, A.cls, A.sched[0]]);
    await R("register_exam_candidate", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_term_id: t2, p_student_id: A.stu[2], p_subjects: [{ exam_schedule_id: sc2 }] });
    await confirm((await one<{ id: string }>(`select id from public.exam_candidate_registrations where exam_term_id=$1`, [t2])).id);
    await rule("PRIOR", "prior_exam", { required_term_id: t2 });
    await rule("APPR", "admin_approval", { approval_ref: "BOARD-NOC-7" });
    const ok = await evalReg(await regId(2)), no = await evalReg(await regId(4));
    expect(ok.findings.find((f) => f.rule_code === "PRIOR")).toBeUndefined();
    expect(no.findings.find((f) => f.rule_code === "PRIOR")).toMatchObject({ result: "warn", source_module: "examinations" });
    expect(no.findings.find((f) => f.rule_code === "APPR")).toMatchObject({ result: "warn", source_module: "governance", source_ref: "BOARD-NOC-7" });
    await rule("PRIOR", "prior_exam", { required_term_id: t2 }, "off"); await rule("APPR", "admin_approval", {}, "off");
  });
});

describe("exception and override workflow", () => {
  let att: string, exc: string;
  it("an exception records the original failure, requester, reason, supporting reference and previous status", async () => {
    await rule("ATT", "attendance", { min_pct: 75 }); att = (await one<{ id: string }>(`select id from public.exam_eligibility_rules where tenant_id=$1 and rule_code='ATT'`, [A.t])).id;
    await enforce(att);
    const id = await regId(1);
    expect((await evalReg(id)).eligibility_status).toBe("ineligible");
    expect(await fc(reqExc(id, "ATT", "late_registration"))).toBe("22023");   // wrong type for the rule
    expect(await fc(reqExc(await regId(2), "ATT", "attendance"))).toBe("P0422");   // nothing failed
    const r = await reqExc(id, "ATT", "attendance"); exc = r.exception_id;
    expect(await fc(reqExc(id, "ATT", "medical"))).toBe("P0409");   // one open exception per rule
    const row = await one<{ status: string; previous_status: string; requested_by: string; supporting_ref: string; original_result: { rule_code: string; result: string; source_module: string } }>(`select * from public.exam_eligibility_exceptions where id=$1`, [exc]);
    expect(row).toMatchObject({ status: "requested", previous_status: "ineligible", requested_by: U.admin, supporting_ref: "DOC-2026-114" });
    expect(row.original_result).toMatchObject({ rule_code: "ATT", result: "fail" });
  });
  it("the requester cannot approve their own exception, in the function or the table", async () => {
    expect(await fc(decide(exc, "approved", U.admin))).toBe("42501");
    expect(await fc(q(`update public.exam_eligibility_exceptions set status='approved', decided_by=requested_by, decided_at=now() where id=$1`, [exc]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("23514");
    expect((await one<{ status: string }>(`select status from public.exam_eligibility_exceptions where id=$1`, [exc])).status).toBe("requested");
  });
  it("approval needs the principal-level permission, and an approved exception leaves the original failure on record", async () => {
    const svc = createExamRegistrationService({ rpc: rpc().rpc, from: () => { throw new Error("unused"); } } as unknown as LedgerDb);
    const st = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };
    for (const role of ["admin_staff", "teacher", "student", "parent"]) expect(await st(svc.decideException({ tenantId: A.t, userId: U.principal2, role }, exc, { decision: "approved", reason: "Reviewed the document" })), role).toBe("403:forbidden");
    const before = await q(`select id from public.exam_eligibility_evaluations where registration_id=$1 and result='fail' and rule_code='ATT'`, [await regId(1)]);
    expect(await decide(exc, "approved")).toMatchObject({ status: "approved", previous_status: "ineligible", new_status: "excepted" });
    expect(await decide(exc, "approved")).toMatchObject({ replayed: true });
    const id = await regId(1);
    expect((await one<{ eligibility_status: string }>(`select eligibility_status from public.exam_candidate_registrations where id=$1`, [id])).eligibility_status).toBe("excepted");
    const after = await q<{ result: string; excepted_by_exception_id: string | null }>(`select result, excepted_by_exception_id from public.exam_eligibility_evaluations where registration_id=$1 and rule_code='ATT' order by evaluated_at, id`, [id]);
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.filter((r) => r.result === "fail").length).toBe(before.length + 1);   // the earlier failure is untouched; the new run records it again, now excepted
    expect(after[after.length - 1]!.excepted_by_exception_id).toBe(exc);
    expect(await q(`select 1 from public.exam_eligibility_evaluations where registration_id=$1 and excepted_by_exception_id is null and rule_code='ATT'`, [id])).not.toHaveLength(0);
    expect((await confirm(id)).status).toBe("confirmed");
  });
  it("permits only a teacher or staff to request and keeps the exception record immutable", async () => {
    const svc = createExamRegistrationService({ rpc: rpc().rpc, from: () => { throw new Error("unused"); } } as unknown as LedgerDb);
    const st = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };
    expect(await st(svc.requestException({ tenantId: A.t, userId: U.stu0, role: "student" }, await regId(3), { rule_code: "ATT", type: "medical", reason: "A documented reason", supporting_ref: "DOC-1" }))).toBe("403:forbidden");
    expect(await fc(q(`update public.exam_eligibility_exceptions set reason='rewritten reason here' where id=$1`, [exc]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
    expect(await fc(q(`delete from public.exam_eligibility_exceptions where id=$1`, [exc]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
    expect(await fc(q(`update public.exam_eligibility_evaluations set result='pass'`).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
  });
  it("revoking an exception demotes a confirmed registration and suspends its admit card", async () => {
    const id = await regId(1);
    await R("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id });
    expect(await decide(exc, "revoked")).toMatchObject({ status: "revoked", new_status: "ineligible" });
    expect(await one(`select status, eligibility_status from public.exam_candidate_registrations where id=$1`, [id])).toMatchObject({ status: "registered", eligibility_status: "ineligible" });
    expect(await one(`select c.status, (select count(*)::int from public.exam_admit_card_versions v where v.admit_card_id=c.id and v.status='revoked') revoked from public.exam_admit_cards c where c.registration_id=$1`, [id])).toMatchObject({ status: "suspended", revoked: 1 });
    expect((await q<{ event_kind: string }>(`select event_kind from public.exam_registration_events where registration_id=$1 order by seq`, [id])).map((e) => e.event_kind)).toContain("status_registered");
    expect(await fc(R("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id }))).toBe("P0422");
  });
  it("a fresh exception can restore eligibility, then the rule is switched off for the remaining tests", async () => {
    const id = await regId(1);
    const x = await reqExc(id, "ATT", "medical");
    expect((await decide(x.exception_id, "approved")).new_status).toBe("excepted");
    expect((await confirm(id)).status).toBe("confirmed");
    await rule("ATT", "attendance", { min_pct: 75 }, "off");
    expect((await evalReg(id)).eligibility_status).toBe("eligible");
  });
});

describe("withdrawal and subject changes", () => {
  it("withdrawing removes the candidate from sittings with a reason, keeps history and frees the registration slot", async () => {
    const first = await reg(A, 6); await confirm(first.registration_id);
    await alloc(A.ses[0]!, [A.stu[6]!]);
    expect(await withdraw(first.registration_id)).toMatchObject({ status: "withdrawn", replayed: false });
    expect(await withdraw(first.registration_id)).toMatchObject({ replayed: true });
    expect(await one(`select status, removed_reason from public.exam_session_candidates where student_id=$1 and session_id=$2`, [A.stu[6], A.ses[0]])).toMatchObject({ status: "removed" });
    expect((await q(`select 1 from public.exam_registration_subjects where registration_id=$1 and status='registered'`, [first.registration_id]))).toHaveLength(0);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.registration.withdrawn'`, [A.t]))).toHaveLength(1);
    expect(await fc(q(`update public.exam_candidate_registrations set roll_number='HY-5555' where id=$1`, [first.registration_id]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
    expect(await fc(q(`delete from public.exam_candidate_registrations where id=$1`, [first.registration_id]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
    const again = await reg(A, 6);   // re-registration keeps the same roll number
    expect(again).toMatchObject({ replayed: false, roll_number: first.roll_number });
    expect(again.registration_id).not.toBe(first.registration_id);
    await withdraw(again.registration_id, "cancelled");
  });
  it("refuses to withdraw a candidate who already has recorded marks", async () => {
    const r = await reg(A, 5); await confirm(r.registration_id);
    await alloc(A.ses[0]!, [A.stu[5]!]);
    await db.query(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, attendance_flag) values ($1,$2,$3,$4,50,'present')`, [A.t, A.sched[0], A.secB, A.stu[5]]);
    expect(await fc(withdraw(r.registration_id))).toBe("P0414");
    expect((await one<{ status: string }>(`select status from public.exam_candidate_registrations where id=$1`, [r.registration_id])).status).toBe("confirmed");
  });
  it("a confirmed candidate can drop a subject (and leaves that sitting) but cannot add one", async () => {
    const id = await regId(2);
    await confirm(id);
    await alloc(A.ses[0]!, [A.stu[2]!]); await alloc(A.ses[1]!, [A.stu[2]!]);
    expect(await fc(R("set_exam_registration_subjects", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_subjects: [{ exam_schedule_id: A.sched[0] }, { exam_schedule_id: A.sched[1] }, { exam_schedule_id: A.sched[2] }], p_reason: "Wants English too" }))).toBe("P0409");
    expect(await fc(R("set_exam_registration_subjects", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_subjects: [{ exam_schedule_id: A.sched[0] }], p_reason: "no" }))).toBe("22023");
    const out = await R<{ removed: string[]; eligibility_status: string }>("set_exam_registration_subjects", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_subjects: [{ exam_schedule_id: A.sched[0] }], p_reason: "Exempt from science" });
    expect(out.removed).toEqual([A.sched[1]]);
    expect(out.eligibility_status).toBe("ineligible");   // science is a mandatory subject: the engine says so
    expect(await one(`select status from public.exam_candidate_registrations where id=$1`, [id])).toMatchObject({ status: "registered" });
    expect((await one<{ status: string }>(`select status from public.exam_session_candidates where student_id=$1 and session_id=$2`, [A.stu[2], A.ses[1]])).status).toBe("removed");
    expect((await one<{ status: string }>(`select status from public.exam_session_candidates where student_id=$1 and session_id=$2`, [A.stu[2], A.ses[0]])).status).toBe("removed");  // Slice 6 closes the Slice 4 gap: a candidate demoted to ineligible leaves every sitting (see exams-m9-operations.test.ts for the marks-held exception)
  });
});

// NOTE: PGlite is a single connection; every test above and below is serialised. Genuine parallel-connection concurrency
// (two confirmations or two roll-number assignments racing) is NOT verified here and remains an outstanding requirement.
describe("seating uses the registered roster", () => {
  let venue: string; const plans: string[] = [];
  it("on an examination that requires registration only confirmed candidates registered for the subject are allocated; the rest are reported", async () => {
    await R("set_exam_registration_policy", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_term_id: A.term, p_registration_closes_at: null, p_require_registration: true, p_admit_card_instructions: "Bring this card and a photo ID." });
    const out = await alloc(A.ses[2]!);   // English is an elective: only stu1 registered it
    expect(out.status).toBe("applied");
    expect(out.allocated).toBe(1);
    const why = Object.fromEntries(out.excluded.map((e) => [e.student_id, e.reason]));
    expect(why[A.stu[8]!]).toBe("not_registered");
    expect(why[A.stu[6]!]).toBe("registration_cancelled");
    expect(why[A.stu[4]!]).toBe("registration_registered");
    expect(why[A.stu[0]!]).toBe("subject_not_registered");
    expect((await q<{ student_id: string }>(`select student_id from public.exam_session_candidates where session_id=$1 and status='active'`, [A.ses[2]])).map((r) => r.student_id)).toEqual([A.stu[1]]);
  });
  it("the database refuses a candidate who is unregistered or unconfirmed, whatever the caller", async () => {
    for (const i of [8, 4]) expect(await fc(q(`insert into public.exam_session_candidates (tenant_id, session_id, student_id, section_id, allocated_by) values ($1,$2,$3,$4,$5)`, [A.t, A.ses[2], A.stu[i], A.secB, U.admin]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0422");
  });
  it("allocates the confirmed roster to the other papers", async () => {
    const m = await alloc(A.ses[0]!), s = await alloc(A.ses[1]!);
    expect(m.excluded.map((e) => e.student_id)).toContain(A.stu[8]);
    const ids = async (ses: string) => (await q<{ student_id: string }>(`select student_id from public.exam_session_candidates where session_id=$1 and status='active'`, [ses])).map((r) => r.student_id);
    expect(await ids(A.ses[1]!)).toEqual(expect.arrayContaining([A.stu[0]!, A.stu[1]!, A.stu[5]!, A.stu[7]!]));
    expect(s.excluded.map((e) => e.student_id)).toContain(A.stu[4]);
  });
  it("an admit card is generated but not ready (and cannot be released) until schedule and seat are published", async () => {
    const out = await R<{ version: number; version_id: string; readiness: { ready: boolean; missing: { reason: string }[] } }>("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: await regId(0) });
    expect(out.version).toBe(1);
    expect(out.readiness.ready).toBe(false);
    expect(out.readiness.missing.map((m) => m.reason)).toEqual(["session_not_published", "session_not_published"]);
    expect(await fc(R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: out.version_id }))).toBe("P0422");
  });
  it("publishes the schedule, assigns a room and publishes a deterministic plan seating only the roster", async () => {
    expect((await R<{ status: string }>("publish_exam_sessions", { p_tenant_id: A.t, p_term_id: A.term, p_actor_user_id: U.principal })).status).toBe("published");
    venue = (await R<{ venue_id: string }>("upsert_exam_venue", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_code: "HALL1", p_name: "Main Hall", p_capacity: 20, p_seat_columns: 5, p_accessible_seats: 2 })).venue_id;
    for (const s of A.ses) {
      await R("assign_exam_room", { p_tenant_id: A.t, p_session_id: s, p_venue_id: venue, p_actor_user_id: U.principal });
      const p = await R<{ plan_id: string }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: s, p_actor_user_id: U.principal });
      expect(await R("verify_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: p.plan_id })).toMatchObject({ reproducible: true, mismatches: 0 });
      expect((await R<{ status: string }>("publish_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: p.plan_id, p_actor_user_id: U.principal })).status).toBe("published");
      plans.push(p.plan_id);
    }
    const seated = await q<{ student_id: string }>(`select student_id from public.exam_seat_allocations where tenant_id=$1`, [A.t]);
    expect(seated.map((r) => r.student_id)).not.toContain(A.stu[8]);   // an unregistered student is never seated
    expect((await q(`select student_id from public.exam_seat_allocations where plan_id=$1`, [plans[2]]))).toHaveLength(1);
    expect(await q(`select student_id, count(*) from public.exam_seat_allocations group by plan_id, student_id having count(*) > 1`)).toHaveLength(0);
  });
});

describe("admit cards", () => {
  let v0: string;
  it("refuses a card for a candidate who is not confirmed and eligible", async () => {
    expect(await fc(R("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: await regId(3) }))).toBe("P0422");
  });
  it("regenerates an unreleased draft without a reason, replays identical content, and releases once ready", async () => {
    const id = await regId(0);
    const g = await R<{ version: number; version_id: string; replayed: boolean; readiness: { ready: boolean } }>("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id });
    expect(g).toMatchObject({ version: 2, replayed: false, readiness: { ready: true } });
    expect(await R("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id })).toMatchObject({ replayed: true, version: 2 });
    expect((await one<{ status: string }>(`select status from public.exam_admit_card_versions where admit_card_id=(select id from public.exam_admit_cards where registration_id=$1) and version=1`, [id])).status).toBe("superseded");
    v0 = g.version_id;
    expect(await R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v0 })).toMatchObject({ status: "released", replayed: false, version: 2 });
    expect(await R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v0 })).toMatchObject({ replayed: true });
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.admit_card.released'`, [A.t]))).toHaveLength(1);
  });
  it("the snapshot carries identity, subjects, dates, venue, seat, roll number and instructions, and nothing sensitive", async () => {
    const snap = (await one<{ snapshot_json: Record<string, unknown> & { subjects: { subject_code: string; session: { starts_at: string }; venue: { code: string }; seat: { seat_no: number } }[] } }>(`select snapshot_json from public.exam_admit_card_versions where id=$1`, [v0])).snapshot_json;
    expect(snap).toMatchObject({ registration: { roll_number: "HY-0001" }, candidate: { admission_no: "A0", class: "Class 8", section: "A" }, examination: { term_code: "HY" }, instructions: "Bring this card and a photo ID." });
    expect(snap.subjects.map((s) => s.subject_code)).toEqual(["MAT", "SCI"]);
    expect(snap.subjects.every((s) => s.session.starts_at && s.venue.code === "HALL1" && s.seat.seat_no >= 1)).toBe(true);
    expect(JSON.stringify(snap)).not.toMatch(/dob|phone|guardian/i);
  });
  it("a student sees only their own released card; fees, attendance, rules and exceptions stay private", async () => {
    const own = (u: string, sql: string) => as(db, { role: "authenticated", userId: u }, () => db.query<{ n: number }>(sql)).then((r) => r.rows[0]!.n);
    expect(await own(U.stu0, `select count(*)::int n from public.exam_admit_card_versions`)).toBe(1);
    expect(await own(U.stu0, `select count(*)::int n from public.exam_candidate_registrations`)).toBe(1);
    expect(await own(U.stu1, `select count(*)::int n from public.exam_admit_card_versions`)).toBe(0);   // stu1 has no released card; stu0's is not visible to them
    for (const t of ["exam_eligibility_evaluations", "exam_eligibility_exceptions", "exam_eligibility_rules", "exam_registration_events"]) {
      expect(await own(U.stu0, `select count(*)::int n from public.${t}`), t).toBe(0);
    }
    expect(await own(U.t1, `select count(*)::int n from public.exam_candidate_registrations`)).toBe(0);   // no candidate enumeration by teachers
    expect(await own(U.principal, `select count(*)::int n from public.exam_candidate_registrations`)).toBeGreaterThan(5);
    expect(await own(U.principalB, `select count(*)::int n from public.exam_candidate_registrations`)).toBe(0);
  });
  it("bulk generation covers the confirmed roster and reports what it skipped", async () => {
    const out = await R<{ generated: number; unchanged: number; skipped: { reason: string }[] }>("generate_exam_admit_cards", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_term_id: A.term });
    expect(out).toMatchObject({ generated: 3, unchanged: 1 });   // stu1, stu5, stu7 new; stu0 already current
    expect(out.skipped.every((s) => typeof s.reason === "string")).toBe(true);
  });
  it("a schedule change makes the released card stale and only a reasoned reissue replaces it, keeping history", async () => {
    const ses = await one<{ version: number }>(`select version from public.exam_sessions where id=$1`, [A.ses[0]]);
    expect((await R<{ status: string }>("reschedule_exam_session", { p_tenant_id: A.t, p_session_id: A.ses[1], p_actor_user_id: U.principal, p_starts_at: at(16, 13), p_ends_at: at(16, 16), p_reason: "Hall clash", p_expected_version: ses.version })).status).toBe("applied");
    const stale = await R<{ student_id: string; released_version: number }[]>("exam_admit_cards_stale", { p_tenant_id: A.t, p_term_id: A.term });
    expect(stale.map((s) => s.student_id)).toContain(A.stu[0]);
    const id = await regId(0);
    expect(await fc(R("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id }))).toBe("22023");
    const g = await R<{ version: number; version_id: string }>("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_reason: "SCI paper moved to the afternoon" });
    expect(g.version).toBe(3);
    expect(await one(`select status from public.exam_admit_card_versions where id=$1`, [v0])).toMatchObject({ status: "released" });   // still valid until the new one is released
    expect(await R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: g.version_id })).toMatchObject({ status: "released", replaced_version: 2 });
    expect(await one(`select status from public.exam_admit_card_versions where id=$1`, [v0])).toMatchObject({ status: "superseded" });
    expect((await q(`select 1 from public.exam_admit_card_versions where admit_card_id=(select admit_card_id from public.exam_admit_card_versions where id=$1) and status='released'`, [g.version_id]))).toHaveLength(1);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.admit_card.reissued'`, [A.t]))).toHaveLength(1);
    expect(await fc(q(`update public.exam_admit_card_versions set snapshot_json='{}'::jsonb where id=$1`, [v0]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
    expect(await fc(q(`delete from public.exam_admit_card_versions where id=$1`, [v0]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("P0414");
  });
  it("a seat override on the published plan is picked up by the reissued card", async () => {
    const venue = (await one<{ id: string }>(`select id from public.exam_venues where tenant_id=$1 and code='HALL1'`, [A.t])).id;
    const planId = (await one<{ id: string }>(`select id from public.exam_seating_plans where session_id=$1 and status='published'`, [A.ses[1]])).id;
    await R("override_exam_seat", { p_tenant_id: A.t, p_plan_id: planId, p_student_id: A.stu[0], p_venue_id: venue, p_seat_no: 20, p_actor_user_id: U.principal, p_reason: "Needs a seat near the door" });
    const id = await regId(0);
    expect((await R<{ student_id: string }[]>("exam_admit_cards_stale", { p_tenant_id: A.t, p_term_id: A.term })).map((s) => s.student_id)).toContain(A.stu[0]);
    const g = await R<{ version: number; version_id: string }>("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_reason: "Seat changed after the override" });
    const sci = (await one<{ s: { seat: { seat_no: number } } }>(`select s from public.exam_admit_card_versions v, jsonb_array_elements(v.snapshot_json->'subjects') s where v.id=$1 and s->>'subject_code'='SCI'`, [g.version_id])).s;
    expect(sci.seat.seat_no).toBe(20);
    await R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: g.version_id });
    expect(await q(`select student_id, count(*) from public.exam_seat_allocations where plan_id=$1 group by student_id having count(*) > 1`, [planId])).toHaveLength(0);
  });
  it("losing eligibility revokes the card and a revoked version can never be released", async () => {
    const id = await regId(1);
    const ver = (await one<{ id: string }>(`select v.id from public.exam_admit_card_versions v join public.exam_admit_cards c on c.id=v.admit_card_id where c.registration_id=$1 and v.status='generated'`, [id])).id;
    await R("set_exam_registration_subjects", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id, p_subjects: [{ exam_schedule_id: A.sched[0] }, { exam_schedule_id: A.sched[2] }], p_reason: "Dropped science" });
    expect(await one(`select status, eligibility_status from public.exam_candidate_registrations where id=$1`, [id])).toMatchObject({ status: "registered", eligibility_status: "ineligible" });
    expect(await fc(R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: ver }))).toBe("P0409");
  });
  it("withdrawing a registration withdraws its card and hides it from the student", async () => {
    const id = await regId(7);
    const v = (await R<{ version_id: string }>("generate_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_registration_id: id })).version_id;   // the unreleased draft predates the SCI reschedule: regenerate first
    await R("release_exam_admit_card", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v });
    await withdraw(id);
    expect((await one<{ status: string }>(`select status from public.exam_admit_cards where registration_id=$1`, [id])).status).toBe("withdrawn");
    expect((await q<{ status: string }>(`select v.status from public.exam_admit_card_versions v join public.exam_admit_cards c on c.id=v.admit_card_id where c.registration_id=$1`, [id])).every((r) => r.status === "revoked" || r.status === "superseded")).toBe(true);
  });
  it("stores only a private storage key: never a public URL, set once", async () => {
    const v = (await one<{ id: string }>(`select v.id from public.exam_admit_card_versions v join public.exam_admit_cards c on c.id=v.admit_card_id where c.registration_id=$1 and v.status in ('generated','released') limit 1`, [await regId(5)])).id;
    expect(await fc(R("attach_exam_admit_card_artifact", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v, p_artifact_ref: "https://cdn.example.com/card.pdf" }))).toBe("22023");
    expect(await fc(q(`update public.exam_admit_card_versions set artifact_ref='https://cdn.example.com/card.pdf' where id=$1`, [v]).catch((e) => { throw new RpcError("db", e.code, e.message); }))).toBe("23514");
    expect(await R("attach_exam_admit_card_artifact", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v, p_artifact_ref: "private/admit-cards/A/HY-0006-v1.pdf" })).toMatchObject({ status: "applied", replayed: false });
    expect(await R("attach_exam_admit_card_artifact", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v, p_artifact_ref: "private/admit-cards/A/HY-0006-v1.pdf" })).toMatchObject({ replayed: true });
    expect(await fc(R("attach_exam_admit_card_artifact", { p_tenant_id: A.t, p_actor_user_id: U.admin, p_version_id: v, p_artifact_ref: "private/other.pdf" }))).toBe("P0414");
  });
});

describe("security, audit and tenant isolation", () => {
  const svc = () => createExamRegistrationService({ rpc: rpc().rpc, from: () => { throw new Error("unused"); } } as unknown as LedgerDb);
  const st = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; if (e instanceof Error && e.name === "ZodError") return "invalid"; throw e; } return "ok"; };
  const NEW = ["exam_eligibility_rules", "exam_candidate_registrations", "exam_registration_subjects", "exam_registration_events", "exam_eligibility_evaluations", "exam_eligibility_exceptions", "exam_admit_cards", "exam_admit_card_versions"];
  it("separates registration, configuration, verification, exception and admit-card permissions", async () => {
    const mk = (role: string) => ({ tenantId: A.t, userId: U.t1, role });
    for (const role of ["teacher", "parent", "student", "accountant", "nobody"]) {
      expect(await st(svc().register(mk(role), A.term, { student_id: A.stu[8] })), `register ${role}`).toBe("403:forbidden");
      expect(await st(svc().generateAdmitCards(mk(role), A.term)), `cards ${role}`).toBe("403:forbidden");
      expect(await st(svc().releaseAdmitCard(mk(role), "00000000-0000-4000-8000-000000000001")), `release ${role}`).toBe("403:forbidden");
      expect(await st(svc().upsertRule(mk(role), A.term, { rule_code: "XX", rule_kind: "fee" })), `rule ${role}`).toBe("403:forbidden");
    }
    expect(await st(svc().enforceRule(mk("admin_staff"), "00000000-0000-4000-8000-000000000001", { policy_reference: "Policy 12" }))).toBe("403:forbidden");   // verification is principal-level
    expect(await st(svc().requestException(mk("teacher"), "00000000-0000-4000-8000-000000000001", { rule_code: "ATT", type: "medical", reason: "short", supporting_ref: "x" }))).toBe("invalid");   // allowed through RBAC, rejected by validation
    expect(await st(svc().decideException(mk("admin_staff"), "00000000-0000-4000-8000-000000000001", { decision: "approved", reason: "ok ok ok" }))).toBe("403:forbidden");
  });
  it("validates input before the database and refuses a public artifact URL at the service", async () => {
    const p = { tenantId: A.t, userId: U.principal, role: "principal" };
    expect(await st(svc().attachArtifact(p, "00000000-0000-4000-8000-000000000001", { artifact_ref: "https://x.example/a.pdf" }))).toBe("invalid");
    expect(await st(svc().withdraw(p, "00000000-0000-4000-8000-000000000001", { kind: "deleted", reason: "because" }))).toBe("invalid");
    expect(await st(svc().upsertRule(p, A.term, { rule_code: "ATT2", rule_kind: "attendance", enforcement: "block" }))).toBe("invalid");   // blocking is never authored directly
  });
  it("the principal works through the service end to end (register, evaluate, confirm)", async () => {
    const p = { tenantId: B.t, userId: U.principalB, role: "principal" };
    const r = await svc().register(p, B.term, { student_id: B.stu[0], subjects: undefined }) as { registration_id: string; roll_number: string };
    expect(r.roll_number).toBe("HY-0001");   // counters are per tenant and examination
    expect(await svc().evaluate(p, r.registration_id)).toMatchObject({ eligibility_status: "eligible" });
    expect(await svc().confirm(p, r.registration_id)).toMatchObject({ status: "confirmed" });
    expect(await svc().detail(p, r.registration_id)).toMatchObject({ registration: { status: "confirmed" } });
  });
  it("no new table is writable by authenticated users, even a principal", async () => {
    for (const t of NEW) {
      expect(await denied(as(db, { role: "authenticated", userId: U.principal }, () => db.query(`delete from public.${t}`))), `delete ${t}`).toBe("42501");
      expect(await denied(as(db, { role: "authenticated", userId: U.principal }, () => db.query(`update public.${t} set tenant_id=tenant_id`))), `update ${t}`).toBe("42501");
    }
    expect((await one<{ n: number }>(`select count(*)::int n from pg_class c where c.relname = any($1) and c.relrowsecurity and c.relforcerowsecurity`, [NEW])).n).toBe(NEW.length);
  });
  it("tenant B cannot touch tenant A registrations, exceptions, cards or rules", async () => {
    const aReg = await regId(0);
    expect(await fc(R("confirm_exam_registration", { p_tenant_id: B.t, p_actor_user_id: U.principalB, p_registration_id: aReg }))).toBe("P0404");
    expect(await fc(R("generate_exam_admit_card", { p_tenant_id: B.t, p_actor_user_id: U.principalB, p_registration_id: aReg }))).toBe("P0404");
    expect(await fc(R("withdraw_exam_registration", { p_tenant_id: B.t, p_actor_user_id: U.principalB, p_registration_id: aReg, p_kind: "withdrawn", p_reason: "not allowed here" }))).toBe("P0404");
    const aExc = (await one<{ id: string }>(`select id from public.exam_eligibility_exceptions where tenant_id=$1 limit 1`, [A.t])).id;
    expect(await fc(R("decide_exam_eligibility_exception", { p_tenant_id: B.t, p_actor_user_id: U.principalB, p_exception_id: aExc, p_decision: "revoked", p_reason: "cross tenant" }))).toBe("P0404");
    expect(await fc(R("register_exam_candidate", { p_tenant_id: B.t, p_actor_user_id: U.principalB, p_term_id: A.term, p_student_id: B.stu[1] }))).toBe("P0404");
    expect(await fc(R("upsert_exam_eligibility_rule", { p_tenant_id: B.t, p_actor_user_id: U.principalB, p_term_id: A.term, p_rule_code: "X1", p_rule_kind: "fee", p_params: {}, p_enforcement: "warn" }))).toBe("P0404");
  });
  it("audits registration, eligibility, exception and admit-card actions without logging evidence details", async () => {
    const actions = (await q<{ action: string }>(`select distinct action from public.dpdp_audit_logs where tenant_id=$1 and action like 'exams.%'`, [A.t])).map((r) => r.action);
    for (const a of ["exams.registration.created", "exams.registration.confirmed", "exams.eligibility.evaluated", "exams.eligibility.rule_saved", "exams.eligibility.rule_enforced", "exams.eligibility.exception_requested",
      "exams.eligibility.exception_approved", "exams.eligibility.exception_revoked", "exams.registration.withdrawn", "exams.admit_card.generated", "exams.admit_card.released", "exams.admit_card.artifact_attached"]) expect(actions, a).toContain(a);
    const blob = JSON.stringify(await q(`select metadata from public.dpdp_audit_logs where tenant_id=$1 and action like 'exams.eligibility.%'`, [A.t]));
    expect(blob).not.toMatch(/outstanding_paise|attendance_pct|DOC-2026/);
  });
});
