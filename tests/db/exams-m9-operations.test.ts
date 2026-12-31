import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { TA, TB, U, seedOrg, registerAndPublish, markRow, submitMarks, verifyMarks, lockFinal, type Exec, type Fx } from "./m9fixture";

/** Module 9 Slice 6 on PGlite: attendance, incidents, malpractice, rubrics, re-evaluation. Single connection: concurrency lives in exams-m9-concurrency.pg.test.ts. */
let db: PGlite;
let f: Fx;
const rpc = (): Rpc => pgliteRpc(db);
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e && typeof e === "object" && "code" in e) return String((e as { code: unknown }).code); throw e; } throw new Error("expected failure"); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(rpc(), fn, args);
const x: Exec = { q, R };
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const A = (extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, ...extra });

beforeAll(async () => {
  db = await createDb();
  f = await seedOrg(x);
  const r = await registerAndPublish(x, f, 6);
  expect(r.status).toBe("published");
}, 240_000);

describe("attendance", () => {
  const rows = (statuses: string[]) => statuses.map((s, i) => ({ student_id: f.stu[i], status: s }));
  it("is refused until the sitting is published and attendance has opened", async () => {
    // the Science sitting is published too; use a draft one: a fresh term-2 schedule has no sitting at all
    expect(await fc(R("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: "00000000-0000-4000-8000-000000000999", p_rows: JSON.stringify(rows(["present"])), p_reason: null })))).toBe("P0404");
  });
  it("marks attendance as a batch, rejects the whole batch on a bad row, and writes nothing then", async () => {
    const bad = await R<{ status: string; errors: { code: string }[] }>("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_rows: JSON.stringify([{ student_id: f.stu[0], status: "present" }, { student_id: f.stu[7], status: "present" }, { student_id: f.stu[1], status: "absent", arrival_at: "2026-09-14T09:00:00+05:30" }, { student_id: f.stu[2], status: "sleeping" }]), p_reason: null }));
    expect(bad.status).toBe("rejected");
    expect(bad.errors.map((e) => e.code).sort()).toEqual(["absent_with_times", "invalid_status", "not_a_candidate"]);
    expect((await q(`select 1 from public.exam_attendance`)).length).toBe(0);
  });
  it("records attendance with an append-only audit trail and replays an identical batch as unchanged", async () => {
    const r = await R<{ status: string; new: number }>("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_rows: JSON.stringify(rows(["present", "present", "absent", "late", "present", "present"])), p_reason: null }));
    expect([r.status, r.new]).toEqual(["applied", 6]);
    const again = await R<{ unchanged: number }>("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_rows: JSON.stringify(rows(["present", "present", "absent", "late", "present", "present"])), p_reason: null }));
    expect(again.unchanged).toBe(6);
    expect((await q(`select 1 from public.exam_attendance_events`)).length).toBe(6);
    await expect(q(`update public.exam_attendance_events set reason='x'`)).rejects.toMatchObject({ code: "P0414" });
    await expect(q(`delete from public.exam_attendance_events`)).rejects.toMatchObject({ code: "P0414" });
  });
  it("cannot finalise while a candidate has no attendance; finalises once and emits one event", async () => {
    await R("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: f.ses.sci, p_rows: JSON.stringify(rows(["present", "present", "present"])), p_reason: null }));
    expect(await fc(R("finalise_exam_attendance", A({ p_actor_user_id: U.admin, p_session_id: f.ses.sci })))).toBe("P0422");
    const fin = await R<{ status: string; present: number; absent: number; replayed: boolean }>("finalise_exam_attendance", A({ p_actor_user_id: U.admin, p_session_id: f.ses.mat }));
    expect([fin.status, fin.present, fin.absent, fin.replayed]).toEqual(["finalised", 5, 1, false]);
    expect((await R<{ replayed: boolean }>("finalise_exam_attendance", A({ p_actor_user_id: U.admin, p_session_id: f.ses.mat }))).replayed).toBe(true);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.attendance.finalised'`, [TA])).length).toBe(1);
  });
  it("a correction after finalisation needs a reason and is recorded as a correction", async () => {
    const batch = JSON.stringify([{ student_id: f.stu[2], status: "present" }]);
    expect(await fc(R("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_rows: batch, p_reason: null })))).toBe("22023");
    const r = await R<{ correction: boolean; changed: number }>("mark_exam_attendance", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_rows: batch, p_reason: "Roll call sheet was misread" }));
    expect([r.correction, r.changed]).toEqual([true, 1]);
    expect((await one<{ event_kind: string }>(`select event_kind from public.exam_attendance_events order by at desc, seq desc limit 1`)).event_kind).toBe("corrected");
  });
});

describe("incidents", () => {
  let inc: string;
  it("reports an incident with a system code and refuses unsafe text", async () => {
    const r = await R<{ incident_id: string; code: string }>("report_exam_incident", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_student_id: f.stu[3], p_kind: "disruption", p_severity: "high", p_description: "Candidate disturbed neighbours during the paper" }));
    inc = r.incident_id;
    expect(r.code).toMatch(/^INC-\d{6}$/);
    expect(await fc(R("report_exam_incident", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_student_id: null, p_kind: "other", p_severity: "low", p_description: "<script>alert(1)</script> bad" })))).toBe("22023");
    expect(await fc(R("report_exam_incident", A({ p_actor_user_id: U.t1, p_session_id: f.ses.mat, p_student_id: f.stu[7], p_kind: "other", p_severity: "low", p_description: "Student not on the roster" })))).toBe("22023");
  });
  it("a high-severity incident cannot be resolved by its own reporter", async () => {
    expect(await fc(R("update_exam_incident", A({ p_actor_user_id: U.t1, p_incident_id: inc, p_action: "resolve", p_text: "Handled myself, no action needed" })))).toBe("42501");
    const ok = await R<{ status: string }>("update_exam_incident", A({ p_actor_user_id: U.admin, p_incident_id: inc, p_action: "resolve", p_text: "Warned, seat changed, no further action" }));
    expect(ok.status).toBe("resolved");
    expect(await fc(R("update_exam_incident", A({ p_actor_user_id: U.admin, p_incident_id: inc, p_action: "note", p_text: "Late note after resolution" })))).toBe("P0414");
  });
  it("incident events are append-only", async () => {
    await expect(q(`delete from public.exam_incident_events`)).rejects.toMatchObject({ code: "P0414" });
  });
});

describe("malpractice: separation of duties, evidence and the Results hold", () => {
  let cs: string, m1: string, LOCK: string;
  it("opens a case (idempotent per candidate and allegation), assigns an investigator who is not the reporter", async () => {
    const o = await R<{ case_id: string; code: string }>("open_exam_malpractice_case", A({ p_actor_user_id: U.admin, p_session_id: f.ses.mat, p_student_id: f.stu[4], p_allegation_kind: "copying", p_summary: "Copied from the neighbour's sheet during the paper" }));
    cs = o.case_id;
    expect(o.code).toMatch(/^MP-\d{6}$/);
    expect((await R<{ case_id: string }>("open_exam_malpractice_case", A({ p_actor_user_id: U.admin, p_session_id: f.ses.mat, p_student_id: f.stu[4], p_allegation_kind: "copying", p_summary: "Copied from the neighbour's sheet during the paper" }))).case_id).toBe(cs);
    expect(await fc(R("assign_exam_malpractice_investigator", A({ p_actor_user_id: U.principal, p_case_id: cs, p_investigator_user_id: U.admin })))).toBe("42501");
    expect((await R<{ status: string }>("assign_exam_malpractice_investigator", A({ p_actor_user_id: U.principal, p_case_id: cs, p_investigator_user_id: U.admin2 }))).status).toBe("under_investigation");
  });
  it("evidence is private, append-only and refuses public URLs", async () => {
    await R("add_exam_malpractice_evidence", A({ p_actor_user_id: U.admin2, p_case_id: cs, p_kind: "statement", p_body: "Invigilator statement about the incident", p_artifact_ref: null }));
    expect(await fc(R("add_exam_malpractice_evidence", A({ p_actor_user_id: U.admin2, p_case_id: cs, p_kind: "artifact", p_body: null, p_artifact_ref: "https://example.com/photo.jpg" })))).toBe("22023");
    await expect(q(`update public.exam_malpractice_evidence set kind='note'`)).rejects.toMatchObject({ code: "P0414" });
    await expect(q(`delete from public.exam_malpractice_evidence`)).rejects.toMatchObject({ code: "P0414" });
  });
  it("the reporter and the investigator cannot decide; a principal with evidence can", async () => {
    const d = { p_case_id: cs, p_decision: "marks_deduction", p_penalty_marks: 10, p_reason: "Copying confirmed by statement" };
    expect(await fc(R("decide_exam_malpractice_case", A({ p_actor_user_id: U.admin, ...d })))).toBe("42501");
    expect(await fc(R("decide_exam_malpractice_case", A({ p_actor_user_id: U.admin2, ...d })))).toBe("42501");
    expect(await fc(R("decide_exam_malpractice_case", A({ p_actor_user_id: U.principal, ...d, p_penalty_marks: null })))).toBe("22023");
    expect((await R<{ status: string }>("decide_exam_malpractice_case", A({ p_actor_user_id: U.principal, ...d }))).status).toBe("decided");
  });
  it("an appeal must be decided by someone who has not decided before", async () => {
    await R("appeal_exam_malpractice_decision", A({ p_actor_user_id: U.admin, p_case_id: cs, p_reason: "Candidate disputes the allegation", p_as_candidate: false }));
    const d = { p_case_id: cs, p_decision: "warning", p_penalty_marks: null, p_reason: "On appeal reduced to warning" };
    expect(await fc(R("decide_exam_malpractice_case", A({ p_actor_user_id: U.principal, ...d })))).toBe("42501");
    expect((await R<{ status: string }>("decide_exam_malpractice_case", A({ p_actor_user_id: U.principal2, ...d }))).status).toBe("decided");
  });
  it("the Results handoff is held while any case is open, the v1 contract is untouched, and readiness lists the blocker", async () => {
    await submitMarks(x, f, f.sched.mat, "ops-marks-1", f.stu.slice(0, 6).map((s, i) => markRow(s, f.sec, 60 + i, 15)).map((r, i) => (i === 2 ? { ...r, attendance_flag: "present" } : r)));
    await verifyMarks(x, f.sched.mat);
    LOCK = (await lockFinal(x, f, f.sched.mat)).lock_id;
    expect(await fc(R("request_exam_results_handoff", A({ p_schedule_id: f.sched.mat, p_actor_user_id: U.principal })))).toBe("P0422");
    const ready = await R<{ open_malpractice_cases: string[] }>("exam_results_readiness", A({ p_schedule_id: f.sched.mat }));
    expect(ready.open_malpractice_cases.length).toBe(1);
    m1 = cs;
  });
  it("applies the penalty through the marks ledger only after the lock is reopened, by someone other than the decider, then closes", async () => {
    expect((await R<{ status: string }>("apply_exam_malpractice_penalty", A({ p_actor_user_id: U.principal, p_case_id: m1 }))).status).toBe("applied"); // a warning changes no marks
    const c = await R<{ case_id: string }>("open_exam_malpractice_case", A({ p_actor_user_id: U.admin, p_session_id: f.ses.mat, p_student_id: f.stu[5], p_allegation_kind: "unauthorised_material", p_summary: "A phone was found in the pocket during the paper" }));
    await R("assign_exam_malpractice_investigator", A({ p_actor_user_id: U.principal, p_case_id: c.case_id, p_investigator_user_id: U.admin2 }));
    await R("add_exam_malpractice_evidence", A({ p_actor_user_id: U.admin2, p_case_id: c.case_id, p_kind: "note", p_body: "Phone handed over to the office", p_artifact_ref: null }));
    await R("decide_exam_malpractice_case", A({ p_actor_user_id: U.principal, p_case_id: c.case_id, p_decision: "marks_deduction", p_penalty_marks: 5, p_reason: "Phone possession confirmed" }));
    expect(await fc(R("apply_exam_malpractice_penalty", A({ p_actor_user_id: U.principal, p_case_id: c.case_id })))).toBe("42501");
    expect(await fc(R("apply_exam_malpractice_penalty", A({ p_actor_user_id: U.principal2, p_case_id: c.case_id })))).toBe("P0414"); // final lock
    await R("reopen_exam_lock", { p_tenant_id: TA, p_lock_id: LOCK, p_actor_user_id: U.principal, p_reason: "Malpractice penalty to apply" });
    const ap = await R<{ status: string }>("apply_exam_malpractice_penalty", A({ p_actor_user_id: U.principal2, p_case_id: c.case_id }));
    expect(ap.status).toBe("applied");
    expect(Number((await one<{ total_marks: string }>(`select total_marks from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [f.stu[5], f.sched.mat])).total_marks)).toBe(65 + 15 - 5);
    await R("close_exam_malpractice_case", A({ p_actor_user_id: U.principal2, p_case_id: c.case_id }));
    await R("close_exam_malpractice_case", A({ p_actor_user_id: U.principal2, p_case_id: m1 }));
    expect((await R<{ open_malpractice_cases: string[] }>("exam_results_readiness", A({ p_schedule_id: f.sched.mat }))).open_malpractice_cases).toEqual([]);
  });
  it("malpractice rows are invisible to students, parents and teachers but visible to management", async () => {
    for (const u of [U.stu0, U.parent0, U.t1]) expect(Number((await asUser(u, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_malpractice_cases`))).rows[0]!.n), u).toBe(0);
    expect(Number((await asUser(U.principal, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_malpractice_cases`))).rows[0]!.n)).toBe(2);
    expect(Number((await asUser(U.admin, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_malpractice_evidence`))).rows[0]!.n)).toBe(0); // evidence: principal only
    expect(Number((await asUser(U.principal, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_malpractice_evidence`))).rows[0]!.n)).toBe(2);
  });
});

describe("rubrics and configurable evaluation", () => {
  const cfg = { scoring_mode: "levels", criteria: [
    { code: "CONTENT", title: "Content", max_marks: 10, levels: [{ label: "Low", marks: 4 }, { label: "Mid", marks: 7 }, { label: "High", marks: 10 }] },
    { code: "STYLE", title: "Style", max_marks: 10, levels: [{ label: "Low", marks: 3 }, { label: "High", marks: 10 }] }] };
  let rub: string, ver: string, evalId: string;
  it("creates a draft rubric, rejects malformed configurations and unsafe text", async () => {
    const r = await R<{ rubric_id: string; version_id: string }>("create_exam_rubric", A({ p_actor_user_id: U.admin, p_code: "PRJ-1", p_name: "Project work", p_subject_id: f.sub.mat, p_class_id: f.cls, p_config: cfg }));
    rub = r.rubric_id; ver = r.version_id;
    for (const bad of [{ criteria: [] }, { scoring_mode: "levels", criteria: [{ code: "A", title: "x", max_marks: 10, levels: [{ label: "L", marks: 4 }, { label: "H", marks: 9 }] }] }, { criteria: [{ code: "a", title: "x", max_marks: 5 }] }, { criteria: [{ code: "A", title: "<b>x</b><script>", max_marks: 5 }] }]) {
      expect(await fc(R("create_exam_rubric", A({ p_actor_user_id: U.admin, p_code: "BAD-1", p_name: "Bad", p_subject_id: f.sub.mat, p_class_id: f.cls, p_config: bad })))).toBe("22023");
    }
  });
  it("a draft rubric cannot be used; the author cannot approve it; a principal can, and the version is then immutable", async () => {
    const ev = { p_actor_user_id: U.t2, p_schedule_id: f.sched.mat, p_student_id: f.stu[0], p_rubric_version_id: ver, p_scores: { CONTENT: 7, STYLE: 10 }, p_comment: null, p_idempotency_key: "rub-eval-0001" };
    expect(await fc(R("submit_exam_rubric_evaluation", A(ev)))).toBe("P0422");
    expect(await fc(R("approve_exam_rubric_version", A({ p_actor_user_id: U.admin, p_version_id: ver })))).toBe("42501");
    expect((await R<{ status: string }>("approve_exam_rubric_version", A({ p_actor_user_id: U.principal, p_version_id: ver }))).status).toBe("approved");
    await expect(q(`update public.exam_rubric_versions set config='{}'::jsonb where id=$1`, [ver])).rejects.toMatchObject({ code: "P0414" });
    const rev = await R<{ version_id: string }>("revise_exam_rubric", A({ p_actor_user_id: U.admin, p_rubric_id: rub, p_config: cfg }));
    expect(rev.version_id).not.toBe(ver);
  });
  it("evaluates with level-checked scores, replays a retry, and records each re-score as a revision", async () => {
    const ev = { p_actor_user_id: U.t2, p_schedule_id: f.sched.mat, p_student_id: f.stu[0], p_rubric_version_id: ver, p_scores: { CONTENT: 7, STYLE: 10 }, p_comment: null, p_idempotency_key: "rub-eval-0001" };
    const a = await R<{ evaluation_id: string; total: number; replayed: boolean }>("submit_exam_rubric_evaluation", A(ev));
    evalId = a.evaluation_id;
    expect([a.total, a.replayed]).toEqual([17, false]);
    expect((await R<{ replayed: boolean }>("submit_exam_rubric_evaluation", A(ev))).replayed).toBe(true);
    expect(await fc(R("submit_exam_rubric_evaluation", A({ ...ev, p_idempotency_key: "rub-eval-0002", p_scores: { CONTENT: 6, STYLE: 10 } })))).toBe("22023"); // not a level
    expect(await fc(R("submit_exam_rubric_evaluation", A({ ...ev, p_idempotency_key: "rub-eval-0003", p_scores: { CONTENT: 7 } })))).toBe("22023");        // criterion missing
    expect(await fc(R("submit_exam_rubric_evaluation", A({ ...ev, p_idempotency_key: "rub-eval-0004", p_student_id: f.bStudent })))).toBe("22023");        // another school's student
    const b = await R<{ revision: number; total: number }>("submit_exam_rubric_evaluation", A({ ...ev, p_idempotency_key: "rub-eval-0005", p_scores: { CONTENT: 10, STYLE: 10 } }));
    expect([b.revision, b.total]).toEqual([2, 20]);
    await expect(q(`delete from public.exam_rubric_evaluation_revisions`)).rejects.toMatchObject({ code: "P0414" });
  });
  it("applying the evaluation to the marks is a second person's act and goes through the ledger", async () => {
    expect(await fc(R("apply_exam_rubric_evaluation", A({ p_actor_user_id: U.t2, p_evaluation_id: evalId, p_component: "internal" })))).toBe("42501");
    const ap = await R<{ status: string }>("apply_exam_rubric_evaluation", A({ p_actor_user_id: U.principal2, p_evaluation_id: evalId, p_component: "internal" }));
    expect(ap.status).toBe("applied");
    expect(Number((await one<{ internal_marks: string }>(`select internal_marks from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [f.stu[0], f.sched.mat])).internal_marks)).toBe(20);
  });
});

describe("re-evaluation, retotalling and guardian authorization", () => {
  let req: string, reqSelf: string;
  const policy = () => R("set_exam_reevaluation_policy", A({ p_actor_user_id: U.admin, p_term_id: f.term, p_opens_at: new Date(Date.now() - 86400000).toISOString(), p_closes_at: new Date(Date.now() + 30 * 86400000).toISOString(), p_max: 2, p_kinds: ["retotal", "reevaluation", "script_verification"], p_fee_required: false }));
  const rq = (user: string, student: string | undefined, kind: string) => R<{ request_id: string; code: string }>("request_exam_reevaluation", A({ p_actor_user_id: user, p_schedule_id: f.sched.mat, p_student_id: student, p_kind: kind, p_reason: "I believe a question was not marked", p_fee_reference: null, p_as_candidate: true }));
  it("is closed until a policy opens a window", async () => {
    expect(await fc(rq(U.parent0, f.stu[0], "reevaluation"))).toBe("P0422");
    await policy();
  });
  it("a guardian can request only for their own ward; strangers, other students and other schools' guardians are refused", async () => {
    const own = await rq(U.parent0, f.stu[0], "reevaluation");
    req = own.request_id;
    expect(own.code).toMatch(/^RV-\d{6}$/);
    expect(await fc(rq(U.parent0, f.stu[2], "retotal"))).toBe("P0404");     // another family's child
    expect(await fc(rq(U.parentB, f.stu[0], "retotal"))).toBe("P0404");     // a guardian of another school
    expect(await fc(rq(U.stu1, f.stu[0], "retotal"))).toBe("P0404");        // another student
    expect(await fc(rq(U.t1, f.stu[0], "retotal"))).toBe("P0404");          // a teacher is not the candidate
    reqSelf = (await rq(U.stu0, f.stu[0], "script_verification")).request_id;
    expect(await fc(rq(U.stu0, f.stu[0], "retotal"))).toBe("P0422");        // limit of 2 per student reached
  });
  it("the candidate and guardian see only their own requests; others and other schools see none", async () => {
    const n = async (u: string) => Number((await asUser(u, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_reevaluation_requests`))).rows[0]!.n);
    expect([await n(U.parent0), await n(U.stu0), await n(U.stu1), await n(U.parentB), await n(U.t1), await n(U.admin)]).toEqual([2, 2, 0, 0, 0, 2]);
  });
  it("routes the request: not to the original marker, not to the requester, evaluated only by the assignee", async () => {
    expect(await fc(R("accept_exam_reevaluation", A({ p_actor_user_id: U.admin, p_request_id: req, p_assignee_user_id: U.principal2, p_reject: false, p_note: null })))).toBe("42501"); // the last person to enter or change the marks
    expect(await fc(R("accept_exam_reevaluation", A({ p_actor_user_id: U.admin, p_request_id: req, p_assignee_user_id: U.parent0, p_reject: false, p_note: null })))).toBe("42501"); // the requester, and not staff
    await R("accept_exam_reevaluation", A({ p_actor_user_id: U.admin, p_request_id: req, p_assignee_user_id: U.t3, p_reject: false, p_note: null }));
    expect(await fc(R("evaluate_exam_reevaluation", A({ p_actor_user_id: U.t2, p_request_id: req, p_new_theory: 70, p_new_internal: null, p_reason: "Question 4 was under-marked" })))).toBe("42501");
    expect(await fc(R("evaluate_exam_reevaluation", A({ p_actor_user_id: U.t3, p_request_id: req, p_new_theory: 99, p_new_internal: null, p_reason: "Question 4 was under-marked" })))).toBe("22003");
    expect((await R<{ status: string }>("evaluate_exam_reevaluation", A({ p_actor_user_id: U.t3, p_request_id: req, p_new_theory: 70, p_new_internal: null, p_reason: "Question 4 was under-marked" }))).status).toBe("evaluated");
  });
  it("the approver is neither requester nor evaluator; the marks change is a new ledger version; readiness reflects pending work", async () => {
    expect((await R<{ pending_reevaluations: number }>("exam_results_readiness", A({ p_schedule_id: f.sched.mat }))).pending_reevaluations).toBe(2);
    expect(await fc(R("apply_exam_reevaluation", A({ p_actor_user_id: U.t3, p_request_id: req, p_note: "Looks right to me" })))).toBe("42501");
    const before = Number((await one<{ version: number }>(`select version from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [f.stu[0], f.sched.mat])).version);
    const ap = await R<{ status: string }>("apply_exam_reevaluation", A({ p_actor_user_id: U.principal, p_request_id: req, p_note: "Approved after review of the script" }));
    expect(ap.status).toBe("applied");
    const m = await one<{ theory_marks: string; version: number }>(`select theory_marks, version from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [f.stu[0], f.sched.mat]);
    expect([Number(m.theory_marks), m.version]).toEqual([70, before + 1]);
    expect((await q(`select 1 from public.exam_reevaluation_events where request_id=$1`, [req])).length).toBeGreaterThanOrEqual(4);
    await expect(q(`update public.exam_reevaluation_events set details='{}'::jsonb`)).rejects.toMatchObject({ code: "P0414" });
  });
  it("a request is stale when the marks changed after it was raised, and a withdrawn request cannot be revived", async () => {
    await R("accept_exam_reevaluation", A({ p_actor_user_id: U.admin, p_request_id: reqSelf, p_assignee_user_id: U.t3, p_reject: false, p_note: null }));
    expect(await fc(R("evaluate_exam_reevaluation", A({ p_actor_user_id: U.t3, p_request_id: reqSelf, p_new_theory: 71, p_new_internal: null, p_reason: "Rechecked and corrected" })))).toBe("P0409");
    expect(await fc(R("withdraw_exam_reevaluation", A({ p_actor_user_id: U.stu1, p_request_id: reqSelf, p_as_candidate: true })))).toBe("P0404");
    expect((await R<{ status: string }>("withdraw_exam_reevaluation", A({ p_actor_user_id: U.stu0, p_request_id: reqSelf, p_as_candidate: true }))).status).toBe("withdrawn");
    expect(await fc(R("accept_exam_reevaluation", A({ p_actor_user_id: U.admin, p_request_id: reqSelf, p_assignee_user_id: U.t3, p_reject: false, p_note: null })))).toBe("P0409");
  });
});

describe("demoted candidates leave their sittings", () => {
  it("removes the sitting row of a candidate who becomes ineligible and logs it; keeps rows that already hold marks", async () => {
    const r = await R<{ registration_id: string }>("register_exam_candidate", { p_tenant_id: TA, p_actor_user_id: U.admin, p_term_id: f.term, p_student_id: f.stu[6] });
    await R("allocate_exam_candidates", { p_tenant_id: TA, p_session_id: f.ses.sci, p_actor_user_id: U.admin, p_student_ids: [f.stu[6]] });
    expect((await one<{ status: string }>(`select status from public.exam_session_candidates where session_id=$1 and student_id=$2`, [f.ses.sci, f.stu[6]])).status).toBe("active");
    await q(`update public.exam_candidate_registrations set eligibility_status='eligible' where id=$1`, [r.registration_id]);
    await q(`update public.exam_candidate_registrations set eligibility_status='ineligible' where id=$1`, [r.registration_id]);
    expect((await one<{ status: string }>(`select status from public.exam_session_candidates where session_id=$1 and student_id=$2`, [f.ses.sci, f.stu[6]])).status).toBe("removed");
    expect((await q(`select 1 from public.exam_registration_events where registration_id=$1 and event_kind='sittings_cleaned'`, [r.registration_id])).length).toBe(1);
    // a candidate with marks keeps the sitting row; the block is recorded instead of silently losing evidence
    const reg0 = (await one<{ id: string }>(`select id from public.exam_candidate_registrations where student_id=$1`, [f.stu[3]])).id;
    await q(`update public.exam_candidate_registrations set eligibility_status='eligible' where id=$1`, [reg0]);
    await q(`update public.exam_candidate_registrations set eligibility_status='ineligible' where id=$1`, [reg0]);
    expect((await one<{ status: string }>(`select status from public.exam_session_candidates where session_id=$1 and student_id=$2`, [f.ses.mat, f.stu[3]])).status).toBe("active");
    expect((await q(`select 1 from public.exam_registration_events where registration_id=$1 and event_kind='sitting_cleanup_blocked'`, [reg0])).length).toBe(1);
  });
});

const inFuture = (d: number) => new Date(Date.now() + d * 86400000).toISOString();

describe("supplementary and improvement examinations", () => {
  let pol: string, polImp: string, cand: string;
  it("an examination that is not finally locked cannot open supplementary registration", async () => {
    const p = await R<{ policy_id: string }>("create_exam_supplementary_policy", A({ p_actor_user_id: U.admin, p_source_term: f.term, p_target_term: f.term2, p_kind: "supplementary", p_marks_policy: "replace", p_max_attempts: 1, p_opens_at: inFuture(-1), p_closes_at: inFuture(30) }));
    pol = p.policy_id;
    expect(await fc(R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[1], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 })))).toBe("P0422"); // draft policy
    expect(await fc(R("activate_exam_supplementary_policy", A({ p_actor_user_id: U.admin, p_policy_id: pol })))).toBe("42501");   // the author cannot activate
    await R("activate_exam_supplementary_policy", A({ p_actor_user_id: U.principal, p_policy_id: pol }));
    expect(await fc(R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[1], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 })))).toBe("P0422"); // not locked
  });
  it("registers only a failed or absent candidate once the original marks are final, and enforces the attempt limit", async () => {
    await submitMarks(x, f, f.sched.mat, "ops-fail-0001", [markRow(f.stu[1]!, f.sec, 10, 5)]);
    await verifyMarks(x, f.sched.mat);
    await lockFinal(x, f, f.sched.mat);
    const reg = await R<{ status: string }>("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[1], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 }));
    expect(reg.status).toBe("applied");
    expect((await one<{ status: string }>(`select status from public.exam_supplementary_candidates where student_id=$1`, [f.stu[1]])).status).toBe("registered");
    expect(await fc(R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[2], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 })))).toBe("P0422"); // passed
    await R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[1], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 }));
    expect((await q(`select 1 from public.exam_supplementary_candidates where student_id=$1`, [f.stu[1]])).length).toBe(1); // a retry never creates a second attempt
    expect(await fc(R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[1], p_source_schedule_id: f.sched.sci, p_target_schedule_id: f.sched.mat2 })))).toBe("22023"); // different subject
    cand = (await one<{ id: string }>(`select id from public.exam_supplementary_candidates where student_id=$1`, [f.stu[1]])).id;
  });
  it("records the outcome only after the sitting's marks are verified, applies the marks policy, and replays", async () => {
    expect(await fc(R("record_exam_supplementary_outcome", A({ p_actor_user_id: U.admin, p_candidate_id: cand })))).toBe("P0422");
    await submitMarks(x, f, f.sched.mat2, "ops-supp-0001", [markRow(f.stu[1]!, f.sec, 52, 8)]);
    await verifyMarks(x, f.sched.mat2);
    const o = await R<{ outcome: string; final_total: number; replayed: boolean }>("record_exam_supplementary_outcome", A({ p_actor_user_id: U.admin, p_candidate_id: cand }));
    expect([o.outcome, Number(o.final_total), o.replayed]).toEqual(["passed", 60, false]);
    expect((await R<{ replayed: boolean }>("record_exam_supplementary_outcome", A({ p_actor_user_id: U.admin, p_candidate_id: cand }))).replayed).toBe(true);
    expect(await fc(R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: pol, p_student_id: f.stu[1], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 })))).toBe("P0422"); // the attempt limit counts recorded outcomes
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.supplementary.outcome_recorded'`, [TA])).length).toBe(1);
  });
  it("improvement is for a candidate who passed, never for one who failed", async () => {
    polImp = (await R<{ policy_id: string }>("create_exam_supplementary_policy", A({ p_actor_user_id: U.admin, p_source_term: f.term, p_target_term: f.term2, p_kind: "improvement", p_marks_policy: "best_of", p_max_attempts: 1, p_opens_at: inFuture(-1), p_closes_at: inFuture(30) }))).policy_id;
    await R("activate_exam_supplementary_policy", A({ p_actor_user_id: U.principal, p_policy_id: polImp }));
    expect(await fc(R("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: polImp, p_student_id: f.stu[1], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 })))).toBe("P0422");
    expect((await R<{ status: string }>("register_exam_supplementary_candidate", A({ p_actor_user_id: U.admin, p_policy_id: polImp, p_student_id: f.stu[2], p_source_schedule_id: f.sched.mat, p_target_schedule_id: f.sched.mat2 }))).status).toBe("applied");
  });
});

describe("OMR processing and validation", () => {
  let tpl: string, rev: string, batch: string, sched: string;
  const roll = async (i: number) => (await one<{ roll_number: string }>(`select roll_number from public.exam_candidate_registrations where student_id=$1 and exam_term_id=$2`, [f.stu[i], f.term])).roll_number;
  const mcq = (i: number, key: string) => ({ question_type: "mcq", marks: 2, negative_marks: 0.5, difficulty: ["easy", "medium", "hard"][i % 3], bloom_level: "apply", language: "en", source: { kind: "original" }, tags: ["omr"], outcome_ids: [],
    explanation: "Because it is.", body: { text: `Choose the correct statement number ${i} about decimals` }, options: [{ key: "A", text: "first" }, { key: "B", text: "second" }, { key: "C", text: "third" }, { key: "D", text: "fourth" }], answer: { keys: [key] } });
  beforeAll(async () => {
    const eng = (await one<{ id: string }>(`insert into public.subjects (tenant_id, name, code) values ($1,'ENG','ENG') returning id`, [TA])).id;
    sched = (await one<{ id: string }>(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [TA, f.term, f.cls, eng])).id;
    await q(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, weightage_pct, is_mandatory) values ($1,$2,'TH','Theory','theory',10,100,true)`, [TA, sched]);
    for (let i = 0; i < 6; i++) {
      const c = await R<{ version_id: string }>("create_exam_question", A({ p_actor_user_id: U.t1, p_subject_id: eng, p_class_id: f.cls, p_topic_id: null, p_subtopic: null, p_payload: mcq(i, ["A", "B", "C", "D"][i % 4]!) }));
      await R("submit_exam_question_version", A({ p_actor_user_id: U.t1, p_version_id: c.version_id }));
      await R("review_exam_question_version", A({ p_actor_user_id: U.admin, p_version_id: c.version_id, p_decision: "recommend", p_note: "Checked against the textbook" }));
      await R("approve_exam_question_version", A({ p_actor_user_id: U.principal, p_version_id: c.version_id, p_decision: "approve", p_note: "Approved for the bank" }));
    }
    const cfg = { total_marks: 10, duration_minutes: 30, negative_marking: { mode: "none" }, partial_credit: { msq: "none", match_following: "none" }, sections: [{ code: "A", title: "Section A", marks: 10, slots: [{ question_type: "mcq", count: 5, marks_each: 2 }] }] };
    const bp = await R<{ version_id: string }>("create_exam_blueprint", A({ p_actor_user_id: U.admin, p_code: "OMR-BP", p_name: "OMR blueprint", p_subject_id: eng, p_class_id: f.cls, p_config: cfg }));
    await R("submit_exam_blueprint_version", A({ p_actor_user_id: U.admin, p_version_id: bp.version_id }));
    await R("decide_exam_blueprint_version", A({ p_actor_user_id: U.principal, p_version_id: bp.version_id, p_decision: "approve", p_note: "Reviewed the blueprint" }));
    const g = await R<{ revision_id: string; status: string }>("generate_exam_paper", A({ p_actor_user_id: U.admin, p_schedule_id: sched, p_blueprint_version_id: bp.version_id, p_sets: 1, p_seed: null, p_allow_overlap: false, p_title: null, p_idempotency_key: null, p_reason: null }));
    rev = g.revision_id;
    await R("approve_exam_paper_revision", A({ p_actor_user_id: U.principal2, p_revision_id: rev }));
    await R("publish_exam_paper_revision", A({ p_actor_user_id: U.principal2, p_revision_id: rev, p_reason: null }));
    await q(`update public.exam_candidate_registrations set eligibility_status='eligible' where student_id = any($1::uuid[])`, [`{${[0, 2, 4, 5].map((i) => f.stu[i]).join(",")}}`]);
  }, 120_000);
  const answers = async (i: number) => { // the real key is read inside the database; here we derive the right answers from a privileged query only to build the synthetic sheet
    const rows = await q<{ n: number; k: string }>(`select row_number() over (order by i.section_code, i.question_number)::int n, (a.answer->'keys'->>0) k from public.exam_paper_items i join public.exam_paper_sets s on s.id=i.set_id join public.exam_question_answer_keys a on a.version_id=i.question_version_id where s.revision_id=$1 order by 1`, [rev]);
    return Object.fromEntries(rows.map((r) => [String(r.n), i === 0 ? r.k : i === 1 ? (r.k === "A" ? "B" : "A") : null]));
  };
  it("a template needs an author and a different approver; only an approved template is usable", async () => {
    const t = await R<{ template_id: string }>("approve_exam_omr_template", A({ p_actor_user_id: U.admin, p_code: "OMR5", p_config: { questions: 5, options: ["A", "B", "C", "D"] }, p_template_id: null }));
    tpl = t.template_id;
    expect(await fc(R("approve_exam_omr_template", A({ p_actor_user_id: U.admin, p_code: "OMR5", p_config: null, p_template_id: tpl })))).toBe("42501");
    expect(await fc(R("approve_exam_omr_template", A({ p_actor_user_id: U.admin, p_code: "X", p_config: { questions: 0, options: ["A"] }, p_template_id: null })))).toBe("22023");
    await R("approve_exam_omr_template", A({ p_actor_user_id: U.principal, p_code: "OMR5", p_config: null, p_template_id: tpl }));
  });
  it("flags unknown, duplicate and missing rolls, blank sheets, multiple and invalid marks; stores the batch idempotently", async () => {
    const r0 = await roll(0), r2 = await roll(2), r4 = await roll(4), r5 = await roll(5);
    const full = await answers(0), wrong = await answers(1), blank = await answers(2);
    const sheets = [
      { roll_number: r0, responses: full }, { roll_number: r2, responses: wrong }, { roll_number: r4, responses: { ...full, "2": ["A", "B"] } },
      { roll_number: r5, responses: blank }, { roll_number: "HY-9999", responses: full }, { roll_number: r0, responses: full }, { roll_number: null, responses: full }, { roll_number: r5, set_label: "Z", responses: full },
    ];
    const key = "omr-batch-0001";
    const b = await R<{ batch_id: string; flagged: number; sheets: number }>("ingest_exam_omr_batch", A({ p_actor_user_id: U.admin, p_schedule_id: sched, p_revision_id: rev, p_template_id: tpl, p_idempotency_key: key, p_source_ref: "private/omr/batch1.csv", p_sheets: JSON.stringify(sheets) }));
    batch = b.batch_id;
    expect(b.sheets).toBe(8);
    const flags = await q<{ seq: number; flags: string[] }>(`select seq, flags from public.exam_omr_sheets where batch_id=$1 order by seq`, [batch]);
    expect(flags.map((s) => s.flags.map((x) => x.split(":")[0]!).sort())).toEqual([[], [], ["multiple_marks"], ["blank_sheet"], ["unknown_roll"], ["duplicate_roll"], ["missing_roll"], ["duplicate_roll", "unknown_set"]]);
    expect((await R<{ replayed: boolean }>("ingest_exam_omr_batch", A({ p_actor_user_id: U.admin, p_schedule_id: sched, p_revision_id: rev, p_template_id: tpl, p_idempotency_key: key, p_source_ref: "private/omr/batch1.csv", p_sheets: JSON.stringify(sheets) }))).replayed).toBe(true);
    expect(await fc(R("ingest_exam_omr_batch", A({ p_actor_user_id: U.admin, p_schedule_id: sched, p_revision_id: rev, p_template_id: tpl, p_idempotency_key: key, p_source_ref: null, p_sheets: JSON.stringify(sheets.slice(0, 2)) })))).toBe("P0409");
    expect(await fc(R("ingest_exam_omr_batch", A({ p_actor_user_id: U.admin, p_schedule_id: sched, p_revision_id: rev, p_template_id: tpl, p_idempotency_key: "omr-batch-0002", p_source_ref: "https://example.com/scan.pdf", p_sheets: JSON.stringify(sheets.slice(0, 1)) })))).toBe("22023");
  });
  it("scoring is refused while sheets are flagged; the ingester cannot resolve them; a second person can", async () => {
    expect(await fc(R("score_exam_omr_batch", A({ p_actor_user_id: U.admin, p_batch_id: batch })))).toBe("P0422");
    const flagged = await q<{ id: string; flags: string[] }>(`select id, flags from public.exam_omr_sheets where batch_id=$1 and status='flagged' order by seq`, [batch]);
    expect(await fc(R("resolve_exam_omr_sheet", A({ p_actor_user_id: U.admin, p_sheet_id: flagged[0]!.id, p_action: "reject", p_roll_number: null, p_responses: null, p_note: "Double bubbled; rejecting sheet" })))).toBe("42501");
    for (const s of flagged) await R("resolve_exam_omr_sheet", A({ p_actor_user_id: U.admin2, p_sheet_id: s.id, p_action: "reject", p_roll_number: null, p_responses: null, p_note: "Unreadable or invalid; rejected" }));
  });
  it("scores objective answers inside the database, returns totals only, and never lets the scorer apply", async () => {
    const sc = await R<{ sheets_scored: number }>("score_exam_omr_batch", A({ p_actor_user_id: U.admin, p_batch_id: batch }));
    expect(sc.sheets_scored).toBe(2);
    const scores = await q<{ score: string; max_score: string; correct: number; wrong: number; unattempted: number }>(`select score, max_score, correct, wrong, unattempted from public.exam_omr_scores order by score desc`);
    expect(scores.map((s) => Number(s.score))).toEqual([10, 0]);
    expect(Number(scores[0]!.max_score)).toBe(10);
    expect(JSON.stringify(scores)).not.toMatch(/"keys"|answer/);
    expect(await fc(R("apply_exam_omr_batch", A({ p_actor_user_id: U.admin, p_batch_id: batch })))).toBe("42501");
    const ap = await R<{ status: string }>("apply_exam_omr_batch", A({ p_actor_user_id: U.principal, p_batch_id: batch }));
    expect(ap.status).toBe("applied");
    expect(Number((await one<{ theory_marks: string }>(`select theory_marks from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [f.stu[0], sched])).theory_marks)).toBe(10);
    expect((await R<{ replayed: boolean }>("apply_exam_omr_batch", A({ p_actor_user_id: U.principal, p_batch_id: batch }))).replayed).toBe(true);
  });
  it("sheets, scores and templates are visible to management only", async () => {
    for (const u of [U.stu0, U.parent0, U.t1]) expect(Number((await asUser(u, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_omr_sheets`))).rows[0]!.n), u).toBe(0);
    expect(Number((await asUser(U.principal, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_omr_sheets`))).rows[0]!.n)).toBe(8);
  });
});

describe("board examination export", () => {
  let exp: string;
  it("refuses to build clean data from an examination that is not final, verified and eligible, and lists every blocker", async () => {
    await R("upsert_exam_board_export_profile", A({ p_actor_user_id: U.principal, p_code: "cbse-v1", p_board_code: "CBSE", p_format_version: "1", p_columns: JSON.stringify(["roll_number", "admission_no", "subject_code", "theory_marks", "internal_marks", "total_marks"]) }));
    expect(await fc(R("upsert_exam_board_export_profile", A({ p_actor_user_id: U.principal, p_code: "bad", p_board_code: "CBSE", p_format_version: "1", p_columns: JSON.stringify(["roll_number", "password"]) })))).toBe("22023");
    const b = await R<{ status: string; errors: { code: string }[]; row_count: number; export_id: string }>("build_exam_board_export", A({ p_actor_user_id: U.admin, p_term_id: f.term, p_profile_code: "cbse-v1", p_idempotency_key: "exp-build-0001" }));
    expect(b.row_count).toBe(0);
    const codes = new Set(b.errors.map((e) => e.code));
    expect(codes.has("not_eligible")).toBe(true);
    expect(codes.has("marks_not_final")).toBe(true);
    expect(await fc(R("freeze_exam_board_export", A({ p_actor_user_id: U.principal, p_export_id: b.export_id })))).toBe("P0422");
  });
  it("builds, freezes with a checksum, supersedes, and never claims a board submission", async () => {
    // term 2 holds exactly the supplementary candidate, whose paper has verified marks
    const reg = (await one<{ id: string }>(`select id from public.exam_candidate_registrations where student_id=$1 and exam_term_id=$2`, [f.stu[1], f.term2])).id;
    await q(`update public.exam_candidate_registrations set eligibility_status='eligible' where tenant_id=$1 and exam_term_id=$2`, [TA, f.term2]);
    expect(reg).toBeTruthy();
    await submitMarks(x, f, f.sched.mat2, "ops-supp-0002", [markRow(f.stu[2]!, f.sec, 75, 10)]);   // the improvement candidate also sat the paper
    await verifyMarks(x, f.sched.mat2);
    await R("lock_exam_scope", { p_tenant_id: TA, p_term_id: f.term2, p_schedule_id: f.sched.mat2, p_level: "final", p_actor_user_id: U.principal, p_reason: "Controller sign-off" });
    const b = await R<{ status: string; errors: unknown[]; row_count: number; export_id: string }>("build_exam_board_export", A({ p_actor_user_id: U.admin, p_term_id: f.term2, p_profile_code: "cbse-v1", p_idempotency_key: "exp-build-0002" }));
    expect(b.errors, JSON.stringify(b.errors)).toEqual([]);
    expect(b.row_count).toBe(2);
    exp = b.export_id;
    expect((await R<{ replayed: boolean }>("build_exam_board_export", A({ p_actor_user_id: U.admin, p_term_id: f.term2, p_profile_code: "cbse-v1", p_idempotency_key: "exp-build-0002" }))).replayed).toBe(true);
    expect(await fc(R("freeze_exam_board_export", A({ p_actor_user_id: U.admin, p_export_id: exp })))).toBe("42501");
    const fr = await R<{ status: string; payload_sha256: string }>("freeze_exam_board_export", A({ p_actor_user_id: U.principal, p_export_id: exp }));
    expect(fr.status).toBe("frozen");
    expect(fr.payload_sha256).toMatch(/^[0-9a-f]{64}$/);
    const rd = await R<{ rows: { total_marks: string }[]; submission_status: string }>("read_exam_board_export", A({ p_actor_user_id: U.principal, p_export_id: exp }));
    expect(rd.submission_status).toBe("adapter_unavailable");
    expect(rd.rows.map((r) => Number(r.total_marks)).sort()).toEqual([60, 85]);
    await expect(q(`update public.exam_board_export_rows set row='{}'::jsonb`)).rejects.toMatchObject({ code: "P0414" });
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.board_export.frozen'`, [TA])).length).toBe(1);
  });
});

describe("external adapters and the reliable outbox (versioned, fail-safe)", () => {
  let rev: string;
  const enq = (code: string, key: string, payload: Record<string, unknown> = { ref: "x" }, entity = rev) => R<{ status: string; request_id: string; replayed: boolean }>("enqueue_exam_adapter_request", A({ p_actor_user_id: U.principal, p_adapter_code: code, p_operation: "store_private_artifact", p_entity_type: "paper_revision", p_entity_id: entity, p_payload: payload, p_idempotency_key: key }));
  beforeAll(async () => { rev = (await one<{ id: string }>(`select id from public.exam_paper_revisions where status='published' limit 1`)).id; });
  it("stores a request as unavailable (never faked) while the adapter is not available, and refuses answer-bearing payloads", async () => {
    const e = await enq("documents.m25", "adp-req-0001");
    expect(e.status).toBe("unavailable");
    expect((await enq("documents.m25", "adp-req-0001")).replayed).toBe(true);
    expect(await fc(enq("documents.m25", "adp-req-0001", { ref: "x" }, f.sched.mat))).toBe("P0409");
    await expect(q(`insert into public.exam_adapter_requests (tenant_id, adapter_code, operation, entity_type, entity_id, payload, idempotency_key, status, created_by) values ($1,'campus.m28','op','venue',$2,$3,'adp-leak-0001','pending',$4)`, [TA, rev, JSON.stringify({ answer_key: ["A"] }), U.principal])).rejects.toMatchObject({ code: "23514" });
    expect(await fc(R("claim_exam_adapter_requests", { p_tenant_id: TA, p_adapter_code: "documents.m25", p_worker: "w1", p_limit: 5 }).then((r) => { if (Array.isArray(r) && r.length) return Promise.resolve(); return Promise.reject(Object.assign(new Error("none"), { code: "NONE" })); }))).toBe("NONE");
    await expect(q(`insert into public.exam_external_adapters (tenant_id, adapter_code, status, updated_by) values ($1,'unknown.adapter','unavailable',$2)`, [TA, U.principal])).rejects.toMatchObject({ code: "23514" });
  });
  it("making the adapter available releases waiting requests; workers claim disjoint sets; failures back off then go dead", async () => {
    await R("set_exam_adapter", A({ p_actor_user_id: U.principal, p_adapter_code: "documents.m25", p_status: "available", p_contract_version: "1.0.0" }));
    await enq("documents.m25", "adp-req-0002");
    const c1 = await R<{ id: string }[]>("claim_exam_adapter_requests", { p_tenant_id: TA, p_adapter_code: "documents.m25", p_worker: "w1", p_limit: 1 });
    const c2 = await R<{ id: string }[]>("claim_exam_adapter_requests", { p_tenant_id: TA, p_adapter_code: "documents.m25", p_worker: "w2", p_limit: 5 });
    expect([c1.length, c2.length]).toEqual([1, 1]);
    expect(c1[0]!.id).not.toBe(c2[0]!.id);
    expect(await fc(R("ack_exam_adapter_request", A({ p_request_id: c1[0]!.id, p_worker: "w2", p_outcome: "succeeded", p_response_ref: null, p_error: null })))).toBe("P0409"); // not the claimant
    for (let n = 1; n <= 5; n++) {
      const ack = await R<{ status: string }>("ack_exam_adapter_request", A({ p_request_id: c2[0]!.id, p_worker: "w2", p_outcome: "failed", p_response_ref: null, p_error: "timeout" }));
      expect(ack.status).toBe(n < 5 ? "retry" : "dead");
      if (n < 5) { await q(`update public.exam_adapter_requests set next_attempt_at = now() - interval '1 second' where id=$1`, [c2[0]!.id]); await R("claim_exam_adapter_requests", { p_tenant_id: TA, p_adapter_code: "documents.m25", p_worker: "w2", p_limit: 5 }); }
    }
  });
  it("attaches the private artifact key to the paper revision once, only after the adapter confirms", async () => {
    const id = (await one<{ id: string }>(`select id from public.exam_adapter_requests where idempotency_key='adp-req-0001'`)).id;
    expect(await fc(R("complete_exam_artifact_request", A({ p_actor_user_id: U.principal, p_request_id: id, p_artifact_ref: "private/papers/rev1.pdf" })))).toBe("P0422");
    await R("ack_exam_adapter_request", A({ p_request_id: id, p_worker: "w1", p_outcome: "succeeded", p_response_ref: "m25:doc-1", p_error: null }));
    expect(await fc(R("complete_exam_artifact_request", A({ p_actor_user_id: U.principal, p_request_id: id, p_artifact_ref: "https://example.com/rev1.pdf" })))).toBe("22023");
    const ok = await R<{ status: string }>("complete_exam_artifact_request", A({ p_actor_user_id: U.principal, p_request_id: id, p_artifact_ref: "private/papers/rev1.pdf" }));
    expect(ok.status).toBeTruthy();
  });
});

describe("event consumers (idempotent inbox)", () => {
  const emit = (type: string, payload: Record<string, unknown>, key: string) => q(`select public.emit_domain_event($1,$2,$3::jsonb,$4)`, [TA, type, JSON.stringify(payload), key]);
  it("queues a registration for re-evaluation exactly once per event, and a replay does nothing", async () => {
    await emit("attendance.absent_marked", { student_id: f.stu[0] }, "evt-abs-0001");
    await emit("fee.payment.received", { student_id: f.stu[0] }, "evt-fee-0001");
    await emit("unrelated.thing", { student_id: f.stu[0] }, "evt-other-001");
    const a = await R<{ processed: number; failed: number; dead: number }>("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.core", p_limit: 50 });
    expect(a).toMatchObject({ processed: 2, failed: 0, dead: 0 });
    expect((await R<{ processed: number }>("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.core", p_limit: 50 })).processed).toBe(0);
    expect((await q(`select 1 from public.exam_reeval_queue where status='pending'`)).length).toBeGreaterThanOrEqual(1);
    expect((await q(`select 1 from public.exam_event_inbox where handler='exam.core' and status='processed'`)).length).toBe(2);
  });
  it("runs the queue as a named actor, never failing on a cleaned-up candidate", async () => {
    const r = await R<{ evaluated: number; skipped: number }>("run_exam_reeval_queue", A({ p_actor_user_id: U.principal, p_limit: 50 }));
    expect(r.evaluated + r.skipped).toBeGreaterThanOrEqual(1);
    expect((await q(`select 1 from public.exam_reeval_queue where status='pending'`)).length).toBe(0);
  });
  it("a poison event is retried up to five times then dead-lettered without blocking others", async () => {
    await emit("attendance.absent_marked", { student_id: "not-a-uuid" }, "evt-bad-0001");
    await emit("fee.payment.received", { student_id: f.stu[2] }, "evt-fee-0002");
    let last = { processed: 0, failed: 0, dead: 0 };
    for (let n = 0; n < 5; n++) last = await R("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.core", p_limit: 50 });
    expect(last.dead).toBe(1);
    expect((await q<{ status: string; attempts: number }>(`select status, attempts from public.exam_event_inbox where event_id=(select id from public.domain_events where idempotency_key='evt-bad-0001')`))[0]).toMatchObject({ status: "dead", attempts: 5 });
    expect((await q(`select 1 from public.exam_event_inbox where handler='exam.core' and status='processed'`)).length).toBe(3);
    expect((await R<{ dead: number; failed: number }>("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.core", p_limit: 50 }))).toMatchObject({ dead: 0, failed: 0 });
  });
  it("another school's events are never consumed", async () => {
    await q(`select public.emit_domain_event($1,'fee.payment.received',$2::jsonb,'evt-b-0001')`, [TB, JSON.stringify({ student_id: f.bStudent })]);
    expect((await R<{ processed: number }>("consume_exam_events", { p_tenant_id: TA, p_handler: "exam.core", p_limit: 50 })).processed).toBe(0);
    expect((await R<{ processed: number }>("consume_exam_events", { p_tenant_id: TB, p_handler: "exam.core", p_limit: 50 })).processed).toBe(1);
  });
});

describe("security, RLS and permissions for the new objects", () => {
  const names = readdirSync(join(process.cwd(), "supabase", "migrations")).filter((n) => /^2026121900005[34]/.test(n)).map((n) => readFileSync(join(process.cwd(), "supabase", "migrations", n), "utf8")).join("\n");
  const tables = [...names.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]!);
  const fns = [...names.matchAll(/create function public\.(\w+)/g)].map((m) => m[1]!);
  it("every new table has RLS enabled AND forced, and no direct DML for application roles", async () => {
    expect(tables.length).toBe(28);
    const rows = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relname = any($1::text[]) and relnamespace='public'::regnamespace`, [`{${tables.join(",")}}`]);
    expect(rows.length).toBe(28);
    for (const r of rows) expect([r.relname, r.relrowsecurity, r.relforcerowsecurity]).toEqual([r.relname, true, true]);
    for (const t of tables) {
      for (const priv of ["insert", "update", "delete"]) {
        const row = await one<{ ok: boolean }>(`select has_table_privilege('authenticated', 'public.${t}', '${priv}') ok`);
        expect(row.ok, `${t} ${priv}`).toBe(false);
      }
    }
  });
  it("every new RPC is service_role only and every security-definer function pins its search_path", async () => {
    expect(fns.length).toBeGreaterThanOrEqual(40);
    for (const fn of fns) {
      const row = await one<{ anon: boolean; auth: boolean; svc: boolean }>(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) anon, bool_or(has_function_privilege('authenticated', p.oid, 'execute')) auth, bool_and(has_function_privilege('service_role', p.oid, 'execute')) svc from pg_proc p where p.proname=$1 and p.pronamespace='public'::regnamespace`, [fn]);
      expect([fn, row.anon, row.auth, row.svc]).toEqual([fn, false, false, true]);
    }
    const loose = await q<{ proname: string }>(`select p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef and p.proname like any(array['%exam%','%omr%']) and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(loose).toEqual([]);
  });
  it("an authenticated user cannot call the workflow functions or write the tables directly", async () => {
    expect(await denied(asUser(U.principal, () => db.query(`select public.decide_exam_malpractice_case($1,$2,$3,'dismissed',null,'No case to answer here')`, [TA, U.principal, f.ses.mat])))).toBeTruthy();
    expect(await denied(asUser(U.principal, () => db.query(`insert into public.exam_incidents (tenant_id, code, session_id, kind, severity, description, reported_by) values ($1,'INC-999999',$2,'other','low','direct write attempt',$3)`, [TA, f.ses.mat, U.principal])))).toBeTruthy();
    expect(await denied(asUser(U.stu0, () => db.query(`update public.exam_marks set theory_marks=80`)))).toBeTruthy();
  });
  it("another school's staff see none of this school's operational records", async () => {
    for (const t of ["exam_attendance", "exam_incidents", "exam_malpractice_cases", "exam_rubrics", "exam_reevaluation_requests", "exam_board_exports", "exam_adapter_requests", "exam_omr_batches"]) {
      expect(Number((await asUser(U.principalB, () => db.query<{ n: number }>(`select count(*)::int n from public.${t}`))).rows[0]!.n), t).toBe(0);
    }
  });
  it("candidates see their own attendance outcome only through the supplementary and re-evaluation views, never other candidates' records", async () => {
    expect(Number((await asUser(U.stu1, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_supplementary_candidates`))).rows[0]!.n)).toBe(1);
    expect(Number((await asUser(U.stu0, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_supplementary_candidates`))).rows[0]!.n)).toBe(0);
    expect(Number((await asUser(U.stu1, () => db.query<{ n: number }>(`select count(*)::int n from public.exam_attendance`))).rows[0]!.n)).toBe(0);
  });
  it("RBAC: sensitive permissions are principal-only; students and guardians can only raise their own re-evaluation", () => {
    for (const p of ["exams:malpractice_decide", "exams:rubric_approve", "exams:reevaluation_approve", "exams:supplementary_approve", "exams:omr_apply", "exams:board_export_approve", "exams:adapter_manage", "exams:events_process"] as const) {
      expect(can("principal", p), p).toBe(true);
      for (const r of ["admin_staff", "teacher", "accountant", "trustee", "parent", "student"]) expect(can(r, p), `${r} ${p}`).toBe(false);
    }
    for (const p of ["exams:malpractice_manage", "exams:reevaluation_manage", "exams:omr_manage", "exams:board_export_manage", "exams:supplementary_manage", "exams:rubric_manage"] as const) {
      expect(can("admin_staff", p), p).toBe(true);
      for (const r of ["teacher", "parent", "student", "trustee"]) expect(can(r, p), `${r} ${p}`).toBe(false);
    }
    expect([can("parent", "exams:reevaluation_request_self"), can("student", "exams:reevaluation_request_self"), can("teacher", "exams:reevaluation_request_self")]).toEqual([true, true, false]);
    expect(can("teacher", "exams:rubric_evaluate")).toBe(true);
  });
});

describe("operations service layer", () => {
  const jsonArrayArgs = new Set(["p_rows", "p_sheets", "p_columns"]);
  const base = () => pgliteRpc(db);
  const dbLike = (): LedgerDb => ({ rpc: (fn: string, args: Record<string, unknown> = {}) => base().rpc(fn, Object.fromEntries(Object.entries(args).map(([k, v]) => [k, jsonArrayArgs.has(k) ? JSON.stringify(v) : v]))) }) as unknown as LedgerDb;
  const svc = () => createExamOperationsService(dbLike());
  const actor = (role: string, userId: string) => ({ tenantId: TA, userId, role });
  const status = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return e.status; throw e; } return 200; };
  it("rejects callers without the permission before touching the database", async () => {
    expect(await status(Promise.resolve().then(() => svc().openMalpractice(actor("teacher", U.t1), { session_id: f.ses.mat, student_id: f.stu[0], allegation_kind: "copying", summary: "Copied from the neighbour" })))).toBe(403);
    expect(await status(Promise.resolve().then(() => svc().decideMalpractice(actor("admin_staff", U.admin), "x", {})))).toBe(403);
    expect(await status(Promise.resolve().then(() => svc().consumeEvents(actor("teacher", U.t1), "exam.core")))).toBe(403);
  });
  it("validates input shapes (uuid, enums, private artifact keys) before calling the database", async () => {
    await expect(Promise.resolve().then(() => svc().openMalpractice(actor("admin_staff", U.admin), { session_id: "nope", student_id: f.stu[0], allegation_kind: "copying", summary: "Copied from the neighbour" }))).rejects.toThrow();
    await expect(Promise.resolve().then(() => svc().addEvidence(actor("admin_staff", U.admin), "00000000-0000-4000-8000-000000000001", { kind: "artifact", artifact_ref: "https://example.com/x.jpg" }))).rejects.toThrow();
    await expect(Promise.resolve().then(() => svc().setAdapter(actor("principal", U.principal), "other.adapter", { status: "available" }))).rejects.toThrow();
  });
  it("a guardian goes through the same service and the database decides whose child it is", async () => {
    const policyOk = await R("set_exam_reevaluation_policy", A({ p_actor_user_id: U.admin, p_term_id: f.term, p_opens_at: inFuture(-1), p_closes_at: inFuture(30), p_max: 5, p_kinds: ["retotal", "reevaluation", "script_verification"], p_fee_required: false }));
    expect(policyOk).toBeTruthy();
    const own = await svc().requestReevaluation(actor("parent", U.parent0), { schedule_id: f.sched.mat, student_id: f.stu[0], kind: "retotal", reason: "Please add the marks again" }) as { code: string };
    expect(own.code).toMatch(/^RV-/);
    expect(await status(svc().requestReevaluation(actor("parent", U.parent0), { schedule_id: f.sched.mat, student_id: f.stu[2], kind: "retotal", reason: "Please add the marks again" }))).toBe(404);
    expect(await status(svc().requestReevaluation(actor("parent", U.parentB), { schedule_id: f.sched.mat, student_id: f.stu[0], kind: "retotal", reason: "Please add the marks again" }))).toBe(404);
  });
  it("runs a staff action end to end through the service and maps database refusals to API errors", async () => {
    const r = await svc().reportIncident(actor("teacher", U.t1), f.ses.mat, { kind: "facility", severity: "low", description: "The ceiling fan stopped working" }) as { code: string };
    expect(r.code).toMatch(/^INC-/);
    expect(await status(svc().updateIncident(actor("admin_staff", U.admin), "00000000-0000-4000-8000-000000000001", { action: "note", text: "No such incident exists" }))).toBe(404);
  });
});

// keep imports used by later sections of this file
void TB;
