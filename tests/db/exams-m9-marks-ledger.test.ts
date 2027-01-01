import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { can } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api/errors";
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";
import { fakeDb } from "../helpers/fake-db";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1",
  teacher1: "10000000-0000-4000-8000-0000000000d1", teacher2: "10000000-0000-4000-8000-0000000000d2",
  parent: "10000000-0000-4000-8000-0000000000c1", student: "10000000-0000-4000-8000-0000000000e1",
  stranger: "10000000-0000-4000-8000-0000000000ff",
};

let db: PGlite;
// The shared adapter only JSON-encodes a fixed list of argument names, so jsonb arguments of this module are encoded here.
const JSONB_ARGS = new Set(["p_rows", "p_adjustments"]);
const rpc = (): Rpc => {
  const base = pgliteRpc(db);
  return { rpc: (fn, args = {}) => base.rpc(fn, Object.fromEntries(Object.entries(args).map(([k, v]) => [k, JSONB_ARGS.has(k) ? JSON.stringify(v) : v]))) };
};
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };

interface Org { t: string; session: string; cls: string; other: string; secA: string; secB: string; secOther: string; subject: string; students: string[]; stuB: string; term: string; sched: string; staff: string }
let A: Org, B: Org;

async function seed(t: string, tag: string): Promise<Org> {
  const ins = async (sql: string, p: unknown[]) => (await one<{ id: string }>(sql, p)).id;
  const session = await ins(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values ($1,'2026-27','2026-04-01','2027-03-31') returning id`, [t]);
  const cls = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [t]);
  const other = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 9','C9') returning id`, [t]);
  const secA = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [t, cls]);
  const secB = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'B') returning id`, [t, cls]);
  const secOther = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [t, other]);
  const subject = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,'Maths','MAT') returning id`, [t]);
  const staff = await ins(`insert into public.staff_profiles (tenant_id, employee_code, full_name) values ($1,$2,'Teacher') returning id`, [t, `${tag}T1`]);
  const students: string[] = [];
  for (let i = 1; i <= 4; i++) {
    const sid = await ins(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,$2,$3,'8') returning id`, [t, `${tag}${i}`, `Student ${tag}${i}`]);
    await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values ($1,$2,$3,$4,$5,$6)`, [t, sid, session, cls, i <= 3 ? secA : secB, i]);
    students.push(sid);
  }
  const stuB = await ins(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,$2,'Other class','9') returning id`, [t, `${tag}9`]);
  await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id) values ($1,$2,$3,$4,$5)`, [t, stuB, session, other, secOther]);
  const term = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, marks_dual_control) values ($1,$2,'Half yearly','HY','marks_entry', true) returning id`, [t, session]);
  const sched = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [t, term, cls, subject]);
  return { t, session, cls, other, secA, secB, secOther, subject, students, stuB, term, sched, staff };
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.teacher1}', 'teacher', 'active'), ('${TA}', '${U.teacher2}', 'teacher', 'active'),
      ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.student}', 'student', 'active');
  `);
  A = await seed(TA, "A");
  B = await seed(TB, "B");
}, 180_000);

const row = (student: string, section: string, theory: number | null, internal: number | null, extra: Record<string, unknown> = {}) =>
  ({ student_id: student, section_id: section, theory_marks: theory, internal_marks: internal, attendance_flag: "present", ...extra });
const submit = (o: Org, key: string, rows: unknown[], extra: Record<string, unknown> = {}) =>
  call<Record<string, unknown> & { errors: { code: string }[] }>(rpc(), "submit_exam_marks", {
    p_tenant_id: o.t, p_schedule_id: o.sched, p_actor_user_id: U.teacher1, p_actor_staff_id: o.staff, p_idempotency_key: key, p_rows: rows, ...extra,
  });

describe("RBAC for Module 9", () => {
  it("grants sensitive permissions only to the right roles", () => {
    for (const p of ["exams:lock", "exams:reopen", "exams:moderate", "exams:results_handoff", "exams:paper_approve", "exams:marks_exception"] as const) {
      expect(can("principal", p), p).toBe(true);
      expect(can("super_admin", p), p).toBe(true);
      for (const r of ["admin_staff", "teacher", "accountant", "trustee", "parent", "student", "nobody"]) expect(can(r, p), `${r} ${p}`).toBe(false);
    }
    // Maker-checker: teachers enter marks but hold no verification right at all.
    expect(can("teacher", "exams:marks_verify")).toBe(false);
    expect(can("teacher", "exams:marks_enter")).toBe(true);
    expect(can("teacher", "exams:invigilate")).toBe(true);
    expect(can("admin_staff", "exams:invigilation_manage")).toBe(true);
    expect(can("teacher", "exams:invigilation_manage")).toBe(false);
    for (const r of ["parent", "student", "trustee", "accountant"]) {
      expect(can(r, "exams:question_bank_read"), r).toBe(false);
      expect(can(r, "exams:marks_verify"), r).toBe(false);
    }
  });
  it("keeps existing exam permissions intact", () => {
    expect(can("teacher", "exams:marks_enter")).toBe(true);
    expect(can("principal", "exams:publish")).toBe(true);
    expect(can("parent", "exams:marks_enter")).toBe(false);
  });
});

describe("batch submission", () => {
  it("applies a valid batch, records history v1, and totals marks", async () => {
    const r = await submit(A, "batch-0001", [row(A.students[0]!, A.secA, 70, 18), row(A.students[1]!, A.secA, 55.5, 15), row(A.students[3]!, A.secB, 40, 10)]);
    expect(r).toMatchObject({ status: "applied", applied: 3, inserted: 3, replayed: false });
    const m = await one<{ total_marks: string; version: number }>(`select total_marks, version from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [A.students[0], A.sched]);
    expect(Number(m.total_marks)).toBe(88);
    expect(m.version).toBe(1);
    expect((await q(`select 1 from public.exam_marks_history where tenant_id=$1 and student_id=$2`, [A.t, A.students[0]])).length).toBe(1);
  });

  it("is idempotent: the same key and payload replays without duplicating or re-versioning", async () => {
    const rows = [row(A.students[0]!, A.secA, 70, 18), row(A.students[1]!, A.secA, 55.5, 15), row(A.students[3]!, A.secB, 40, 10)];
    const again = await submit(A, "batch-0001", rows);
    expect(again.replayed).toBe(true);
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_marks where exam_schedule_id=$1`, [A.sched])).n).toBe(3);
    expect((await one<{ v: number }>(`select version v from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [A.students[0], A.sched])).v).toBe(1);
    expect(await failCode(submit(A, "batch-0001", [row(A.students[0]!, A.secA, 71, 18)]))).toBe("P0409");
  });

  it("rejects the whole batch with row-level errors and writes nothing", async () => {
    const before = (await one<{ n: number }>(`select count(*)::int n from public.exam_marks`)).n;
    const r = await submit(A, "batch-bad-01", [
      row(A.students[2]!, A.secA, 81, 5),                          // above theory max (80)
      row(A.students[2]!, A.secA, 10, 5),                          // duplicate in batch
      row(A.students[0]!, A.secA, 12.345, 5),                      // precision
      row(A.stuB, A.secOther, 10, 5),                              // other class
      row(A.students[1]!, A.secA, null, 5, { attendance_flag: "absent", internal_marks: 5 }), // absent with marks
      row(B.students[0]!, A.secA, 10, 5),                          // another tenant's student is not on the roster
    ]);
    expect(r.status).toBe("rejected");
    const codes = (r.errors as { code: string }[]).map((e) => e.code).sort();
    expect(codes).toEqual(["absent_with_marks", "duplicate_row", "invalid_precision", "marks_out_of_range", "student_not_enrolled", "wrong_class"]);
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_marks`)).n).toBe(before);
  });

  it("enforces teacher section scope passed by the service layer", async () => {
    const r = await submit(A, "batch-scope1", [row(A.students[3]!, A.secB, 30, 10)], { p_allowed_section_ids: [A.secA] });
    expect(r.status).toBe("rejected");
    expect(r.errors[0]!.code).toBe("forbidden_section");
  });

  it("allows an absent candidate to carry marks only with an authorised exception", async () => {
    const withReason = row(A.students[2]!, A.secA, 20, 5, { attendance_flag: "absent", absent_exception_reason: "Re-sat after medical approval" });
    expect((await submit(A, "batch-exc-01", [withReason])).status).toBe("rejected");
    const ok = await submit(A, "batch-exc-02", [withReason], { p_allow_absent_exception: true });
    expect(ok.status).toBe("applied");
    const m = await one<{ absent_exception_by: string }>(`select absent_exception_by from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [A.students[2], A.sched]);
    expect(m.absent_exception_by).toBe(U.teacher1);
  });

  it("a correction creates a new version and keeps the original value", async () => {
    await submit(A, "batch-fix-01", [row(A.students[0]!, A.secA, 72, 18)]);
    const hist = await q<{ version: number; theory_marks: string }>(`select version, theory_marks from public.exam_marks_history where tenant_id=$1 and student_id=$2 order by version`, [A.t, A.students[0]]);
    expect(hist.map((h) => [h.version, Number(h.theory_marks)])).toEqual([[1, 70], [2, 72]]);
  });

  it("serialises concurrent submissions for the same candidate without losing a version", async () => {
    const a = submit(A, "batch-conc-a1", [row(A.students[1]!, A.secA, 60, 10)]);
    const b = submit(A, "batch-conc-b1", [row(A.students[1]!, A.secA, 61, 10)]);
    const [ra, rb] = await Promise.all([a, b]);
    expect([ra.status, rb.status]).toEqual(["applied", "applied"]);
    const hist = await q<{ version: number }>(`select version from public.exam_marks_history where tenant_id=$1 and student_id=$2 order by version`, [A.t, A.students[1]]);
    expect(hist.map((h) => h.version)).toEqual([...new Set(hist.map((h) => h.version))]);
    expect(hist.length).toBeGreaterThanOrEqual(3);
  });

  it("the legacy upsert path is still versioned and cannot exceed maxima", async () => {
    await q(`update public.exam_marks set remarks='legacy' where student_id=$1 and exam_schedule_id=$2`, [A.students[3], A.sched]);
    expect((await one<{ version: number }>(`select version from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [A.students[3], A.sched])).version).toBe(2);
    await expect(q(`update public.exam_marks set theory_marks=95 where student_id=$1 and exam_schedule_id=$2`, [A.students[3], A.sched])).rejects.toMatchObject({ code: "22003" });
  });
});

describe("history is append-only", () => {
  it("rejects update and delete of history even for service_role", async () => {
    const h = await one<{ id: string }>(`select id from public.exam_marks_history where tenant_id=$1 limit 1`, [A.t]);
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`update public.exam_marks_history set theory_marks=99 where id=$1`, [h.id])))).toBe("42501");
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`delete from public.exam_marks_history where id=$1`, [h.id])))).toBe("42501");
    expect(await denied(db.query(`update public.exam_marks_history set theory_marks=99 where id=$1`, [h.id]))).toBe("P0414");
  });
});

describe("dual-control verification", () => {
  it("blocks self-verification when dual control is on, and allows a second user", async () => {
    const args = { p_tenant_id: A.t, p_schedule_id: A.sched, p_decision: "verify" };
    expect(await failCode(call(rpc(), "verify_exam_marks", { ...args, p_actor_user_id: U.teacher1 }))).toBe("42501");
    const ok = await call<{ count: number }>(rpc(), "verify_exam_marks", { ...args, p_actor_user_id: U.teacher2 });
    expect(ok.count).toBeGreaterThan(0);
    expect((await q(`select 1 from public.exam_marks where exam_schedule_id=$1 and verification_status='entered'`, [A.sched])).length).toBe(0);
  });
  it("re-entry after verification resets the mark to 'entered' as a new version", async () => {
    const bare = await submit(A, "batch-reent-0", [row(A.students[0]!, A.secA, 73, 18)]);
    expect(bare).toMatchObject({ status: "rejected", applied: 0 });
    expect(bare.errors[0]!.code).toBe("correction_note_required");
    await submit(A, "batch-reent-1", [row(A.students[0]!, A.secA, 73, 18, { correction_note: "script re-checked, totalling error" })]);
    const m = await one<{ verification_status: string; verified_by_user_id: string | null }>(`select verification_status, verified_by_user_id from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [A.students[0], A.sched]);
    expect(m).toEqual({ verification_status: "entered", verified_by_user_id: null });
    await call(rpc(), "verify_exam_marks", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher2, p_decision: "verify" });
  });
  it("requires a reason to reject", async () => {
    expect(await failCode(call(rpc(), "verify_exam_marks", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher2, p_decision: "reject" }))).toBe("22023");
  });
});

describe("moderation", () => {
  let modId: string; let markId: string;
  it("a proposal changes nothing and records original, proposed, variance and reason", async () => {
    markId = (await one<{ id: string }>(`select id from public.exam_marks where student_id=$1 and exam_schedule_id=$2`, [A.students[0], A.sched])).id;
    const r = await call<{ moderation_ids: string[] }>(rpc(), "propose_exam_moderation", {
      p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher1, p_adjustments: [{ mark_id: markId, theory_marks: 78, reason: "Paper was harder than planned" }],
    });
    modId = r.moderation_ids[0]!;
    const m = await one<{ theory_marks: string }>(`select theory_marks from public.exam_marks where id=$1`, [markId]);
    expect(Number(m.theory_marks)).toBe(73);
    const mod = await one<{ original_total: string; proposed_total: string; exceeds_variance: boolean }>(`select original_total, proposed_total, exceeds_variance from public.exam_mark_moderations where id=$1`, [modId]);
    expect([Number(mod.original_total), Number(mod.proposed_total), mod.exceeds_variance]).toEqual([91, 96, false]);
  });
  it("the proposer cannot decide their own adjustment", async () => {
    expect(await failCode(call(rpc(), "decide_exam_moderation", { p_tenant_id: A.t, p_moderation_id: modId, p_actor_user_id: U.teacher1, p_decision: "approve" }))).toBe("42501");
  });
  it("approval by a different user applies the change as a new version with full history", async () => {
    const r = await call<{ status: string; version: number }>(rpc(), "decide_exam_moderation", { p_tenant_id: A.t, p_moderation_id: modId, p_actor_user_id: U.principalA, p_decision: "approve", p_reason: "Approved by CoE" });
    expect(r.status).toBe("approved");
    const m = await one<{ theory_marks: string; verification_status: string; version: number }>(`select theory_marks, verification_status, version from public.exam_marks where id=$1`, [markId]);
    expect([Number(m.theory_marks), m.verification_status, m.version]).toEqual([78, "moderated", r.version]);
    const hist = await q<{ theory_marks: string; change_kind: string }>(`select theory_marks, change_kind from public.exam_marks_history where exam_mark_id=$1 order by version desc limit 2`, [markId]);
    expect(hist.map((h) => [Number(h.theory_marks), h.change_kind])).toEqual([[78, "moderation"], [73, "verification"]]);
    expect(await failCode(call(rpc(), "decide_exam_moderation", { p_tenant_id: A.t, p_moderation_id: modId, p_actor_user_id: U.principalA, p_decision: "approve" }))).toBe("P0409");
  });
  it("a stale proposal (mark changed meanwhile) cannot be approved", async () => {
    const r = await call<{ moderation_ids: string[] }>(rpc(), "propose_exam_moderation", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher1, p_adjustments: [{ mark_id: markId, theory_marks: 80, reason: "Second look at the paper" }] });
    await submit(A, "batch-stale-01", [row(A.students[0]!, A.secA, 74, 18, { correction_note: "marks re-checked against the script" })]);
    expect(await failCode(call(rpc(), "decide_exam_moderation", { p_tenant_id: A.t, p_moderation_id: r.moderation_ids[0]!, p_actor_user_id: U.principalA, p_decision: "approve" }))).toBe("P0409");
    await call(rpc(), "decide_exam_moderation", { p_tenant_id: A.t, p_moderation_id: r.moderation_ids[0]!, p_actor_user_id: U.principalA, p_decision: "reject", p_reason: "stale" });
    await call(rpc(), "verify_exam_marks", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher2, p_decision: "verify" });
  });
});

describe("locks, reopening and the Results handoff", () => {
  let lockId: string;
  it("refuses a final lock while marks are unverified", async () => {
    await submit(A, "batch-unver-1", [row(A.students[1]!, A.secA, 62, 10, { correction_note: "marks re-checked against the script" })]);
    expect(await failCode(call(rpc(), "lock_exam_scope", { p_tenant_id: A.t, p_term_id: A.term, p_schedule_id: A.sched, p_level: "final", p_actor_user_id: U.principalA }))).toBe("P0422");
    await call(rpc(), "verify_exam_marks", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher2, p_decision: "verify" });
  });
  it("refuses handoff before a final lock", async () => {
    expect(await failCode(call(rpc(), "request_exam_results_handoff", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.principalA }))).toBe("P0422");
  });
  it("a final lock rejects every write path, including batch, verify, moderation and raw updates", async () => {
    lockId = (await call<{ lock_id: string }>(rpc(), "lock_exam_scope", { p_tenant_id: A.t, p_term_id: A.term, p_schedule_id: A.sched, p_level: "final", p_actor_user_id: U.principalA, p_reason: "CoE sign-off" })).lock_id;
    expect(await failCode(submit(A, "batch-locked-1", [row(A.students[0]!, A.secA, 10, 10)]))).toBe("P0414");
    expect(await failCode(call(rpc(), "verify_exam_marks", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher2, p_decision: "reject", p_reason: "late doubt" }))).toBe("P0414");
    await expect(q(`update public.exam_marks set theory_marks=1 where exam_schedule_id=$1`, [A.sched])).rejects.toMatchObject({ code: "P0414" });
    await expect(q(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks) values ($1,$2,$3,$4,1)`, [A.t, A.sched, A.secB, A.students[2]])).rejects.toMatchObject({ code: "P0414" });
  });
  it("hands off locked, verified marks once; a duplicate request replays", async () => {
    const h1 = await call<{ handoff_id: string; source_version: number; replayed: boolean }>(rpc(), "request_exam_results_handoff", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.principalA });
    expect([h1.source_version, h1.replayed]).toEqual([1, false]);
    const h2 = await call<{ handoff_id: string; replayed: boolean }>(rpc(), "request_exam_results_handoff", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.principalA });
    expect([h2.handoff_id, h2.replayed]).toEqual([h1.handoff_id, true]);
    const p = (await one<{ payload_json: { contract: string; candidates: unknown[] } }>(`select payload_json from public.exam_results_handoffs where id=$1`, [h1.handoff_id])).payload_json;
    expect(p.contract).toBe("exam-results-handoff.v1");
    expect(p.candidates.length).toBe(4);
    expect(JSON.stringify(p)).not.toContain(B.t);
    // ack is retry-safe
    expect((await call<{ status: string }>(rpc(), "ack_exam_results_handoff", { p_tenant_id: A.t, p_handoff_id: h1.handoff_id, p_outcome: "failed", p_error: "timeout" })).status).toBe("failed");
    expect((await call<{ status: string }>(rpc(), "ack_exam_results_handoff", { p_tenant_id: A.t, p_handoff_id: h1.handoff_id, p_outcome: "acknowledged" })).status).toBe("acknowledged");
    expect((await call<{ replayed: boolean }>(rpc(), "ack_exam_results_handoff", { p_tenant_id: A.t, p_handoff_id: h1.handoff_id, p_outcome: "acknowledged" })).replayed).toBe(true);
    const ev = await q(`select event_type from public.domain_events where tenant_id=$1 and event_type like 'examination.%'`, [A.t]);
    expect(ev.map((e) => (e as { event_type: string }).event_type)).toEqual(expect.arrayContaining(["examination.marks.submitted", "examination.marks.verified", "examination.marks.moderated", "examination.marks.locked", "examination.results.handoff_requested", "examination.results.handoff_completed"]));
  });
  it("reopening needs a real reason, preserves history, allows a correction, and a new handoff gets a new source version", async () => {
    expect(await failCode(call(rpc(), "reopen_exam_lock", { p_tenant_id: A.t, p_lock_id: lockId, p_actor_user_id: U.principalA, p_reason: "oops" }))).toBe("22023");
    await call(rpc(), "reopen_exam_lock", { p_tenant_id: A.t, p_lock_id: lockId, p_actor_user_id: U.principalA, p_reason: "Re-evaluation outcome approved" });
    expect((await one<{ status: string; reopen_reason: string }>(`select status, reopen_reason from public.exam_locks where id=$1`, [lockId])).status).toBe("reopened");
    await submit(A, "batch-after-reopen", [row(A.students[0]!, A.secA, 75, 18, { correction_note: "marks re-checked against the script" })]);
    expect((await q(`select 1 from public.exam_marks_history where exam_mark_id=(select id from public.exam_marks where student_id=$1 and exam_schedule_id=$2)`, [A.students[0], A.sched])).length).toBeGreaterThanOrEqual(5);
    await call(rpc(), "verify_exam_marks", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.teacher2, p_decision: "verify" });
    await call(rpc(), "lock_exam_scope", { p_tenant_id: A.t, p_term_id: A.term, p_schedule_id: A.sched, p_level: "final", p_actor_user_id: U.principalA });
    const h = await call<{ source_version: number; handoff_id: string }>(rpc(), "request_exam_results_handoff", { p_tenant_id: A.t, p_schedule_id: A.sched, p_actor_user_id: U.principalA });
    expect(h.source_version).toBe(2);
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_results_handoffs where exam_schedule_id=$1 and status='superseded'`, [A.sched])).n).toBe(1);
  });
});

describe("RLS and tenant isolation on the new tables", () => {
  const NEW = ["exam_locks", "exam_mark_submissions", "exam_marks_history", "exam_mark_moderations", "exam_results_handoffs"];
  it("enables AND forces RLS and gives clients no write privileges", async () => {
    for (const t of NEW) {
      const r = await one<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`);
      expect(r, t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect(await denied(asUser(U.principalA, () => db.query(`delete from public.${t}`))), t).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`update public.${t} set tenant_id = tenant_id`))), t).toBe("42501");
    }
  });
  it("principal sees only their own tenant; teacher sees no history/moderation/handoffs; parent, student and strangers see nothing", async () => {
    const count = async (u: string, t: string) => (await asUser(u, () => db.query<{ n: number }>(`select count(*)::int n from public.${t}`))).rows[0]!.n;
    for (const t of ["exam_marks_history", "exam_mark_moderations", "exam_results_handoffs"]) {
      expect(await count(U.principalA, t), t).toBeGreaterThan(0);
      expect(await count(U.principalB, t), `${t} other tenant`).toBe(0);
      for (const u of [U.teacher1, U.parent, U.student, U.stranger]) expect(await count(u, t), `${t} ${u}`).toBe(0);
    }
    expect(await count(U.teacher1, "exam_locks")).toBeGreaterThan(0);
    for (const u of [U.parent, U.student, U.stranger, U.principalB]) expect(await count(u, "exam_locks")).toBe(0);
  });
  it("blocks every client role from calling the write RPCs", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      const code = await denied(as(db, { role, userId: U.principalA }, () => db.query(`select public.lock_exam_scope($1,$2,null,'final',$3,null)`, [A.t, A.term, U.principalA])));
      expect(code, role).toBe("42501");
    }
  });
  it("cannot touch another tenant's schedule through the RPCs", async () => {
    expect(await failCode(call(rpc(), "submit_exam_marks", { p_tenant_id: B.t, p_schedule_id: A.sched, p_actor_user_id: U.principalB, p_actor_staff_id: null, p_idempotency_key: "cross-tenant-1", p_rows: [row(A.students[0]!, A.secA, 1, 1)] }))).toBe("P0404");
  });
});

describe("ledger service: server-side authorisation", () => {
  let freshSched: string;
  const actor = (role: string, userId: string, designation: string | null = null) => ({ tenantId: A.t, userId, role, designation });
  const svc = () => {
    const lookups = fakeDb({
      exam_schedules: [{ id: A.sched, tenant_id: A.t, exam_term_id: A.term }, { id: freshSched, tenant_id: A.t, exam_term_id: A.term }],
      exam_terms: [{ id: A.term, tenant_id: A.t, academic_session_id: A.session }],
      staff_profiles: [{ id: A.staff, tenant_id: A.t, user_id: U.teacher1 }],
      teacher_assignments: [{ tenant_id: A.t, staff_id: A.staff, academic_session_id: A.session, section_id: A.secA }],
    }).db;
    return createExamLedgerService({ rpc: rpc().rpc, from: (t: string) => lookups.from(t) } as unknown as LedgerDb);
  };
  const status = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };

  beforeAll(async () => {
    const other = (await one<{ id: string }>(`insert into public.subjects (tenant_id, name, code) values ($1,'Science','SCI') returning id`, [A.t])).id;
    freshSched = (await one<{ id: string }>(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [A.t, A.term, A.cls, other])).id;
  });

  it("denies every non-entering role before touching the database", async () => {
    for (const role of ["parent", "student", "accountant", "trustee", "nobody"]) {
      expect(await status(svc().submitMarks(actor(role, U.parent), freshSched, "key-for-role", { rows: [row(A.students[0]!, A.secA, 1, 1)] })), role).toBe("403:forbidden");
    }
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_marks where exam_schedule_id=$1`, [freshSched])).n).toBe(0);
  });
  it("requires an Idempotency-Key", async () => {
    expect(await status(svc().submitMarks(actor("teacher", U.teacher1), freshSched, null, { rows: [row(A.students[0]!, A.secA, 1, 1)] }))).toBe("400:idempotency_key_required");
  });
  it("a teacher can enter marks only for assigned sections", async () => {
    const r = (await svc().submitMarks(actor("teacher", U.teacher1), freshSched, "teacher-batch-1", { rows: [row(A.students[0]!, A.secA, 30, 10), row(A.students[3]!, A.secB, 30, 10)] })) as { status: string; errors: { code: string }[] };
    expect(r.status).toBe("rejected");
    expect(r.errors.map((e) => e.code)).toEqual(["forbidden_section"]);
    const ok = (await svc().submitMarks(actor("teacher", U.teacher1), freshSched, "teacher-batch-2", { rows: [row(A.students[0]!, A.secA, 30, 10)] })) as { status: string };
    expect(ok.status).toBe("applied");
  });
  it("a teacher cannot grant an absent-candidate exception; the principal can", async () => {
    const exc = row(A.students[1]!, A.secA, 10, 5, { attendance_flag: "absent", absent_exception_reason: "Medical re-sit approved" });
    const t = (await svc().submitMarks(actor("teacher", U.teacher1), freshSched, "teacher-exc-01", { rows: [exc] })) as { status: string };
    expect(t.status).toBe("rejected");
    const p = (await svc().submitMarks(actor("principal", U.principalA), freshSched, "principal-exc-1", { rows: [exc] })) as { status: string };
    expect(p.status).toBe("applied");
  });
  it("only the principal can lock, reopen, moderate or hand off", async () => {
    for (const role of ["teacher", "admin_staff", "accountant", "parent", "student"]) {
      const a = actor(role, U.teacher1);
      expect(await status(svc().lock(a, A.term, { level: "final" })), `lock ${role}`).toBe("403:forbidden");
      expect(await status(svc().reopen(a, A.term, { reason: "long enough reason" })), `reopen ${role}`).toBe("403:forbidden");
      expect(await status(svc().proposeModeration(a, freshSched, { adjustments: [{ mark_id: A.term, theory_marks: 1, reason: "reason" }] })), `moderate ${role}`).toBe("403:forbidden");
      expect(await status(svc().requestHandoff(a, freshSched)), `handoff ${role}`).toBe("403:forbidden");
    }
  });
  it("maps database failures to safe API errors", async () => {
    const p = actor("principal", U.principalA);
    expect(await status(svc().lock(p, A.term, { exam_schedule_id: freshSched, level: "final" }))).toBe("422:not_ready"); // unverified marks
    expect(await status(svc().submitMarks(actor("teacher", U.teacher1), A.sched, "locked-batch-1", { rows: [row(A.students[0]!, A.secA, 1, 1)] }))).toBe("409:locked");
    expect(await status(svc().requestHandoff(p, "00000000-0000-4000-8000-00000000dead"))).toBe("404:not_found");
  });
  it("maker-checker reaches the API: teachers, plain office staff and the entrant cannot verify; the principal or exam controller can", async () => {
    const verify = (a: ReturnType<typeof actor>) => svc().verifyMarks(a, freshSched, { decision: "verify" });
    const verified = async () => (await one<{ n: number }>(`select count(*)::int n from public.exam_marks where exam_schedule_id=$1 and verification_status='verified'`, [freshSched])).n;
    // a teacher (entrant or not) holds no verification right
    expect(await status(verify(actor("teacher", U.teacher1)))).toBe("403:forbidden");
    expect(await status(verify(actor("teacher", U.teacher2)))).toBe("403:forbidden");
    // office staff without the exam controller designation cannot verify, whatever their user id
    expect(await status(verify(actor("admin_staff", U.stranger)))).toBe("403:forbidden");
    expect(await status(verify(actor("admin_staff", U.stranger, "accounts_officer")))).toBe("403:forbidden");
    // the super admin is deliberately not a checker
    expect(await status(verify(actor("super_admin", U.stranger)))).toBe("403:forbidden");
    // a principal who entered one of these marks (the absent-candidate exception) cannot verify the batch
    expect(await status(verify(actor("principal", U.principalA)))).toBe("403:forbidden");
    expect(await verified()).toBe(0);
    // a different principal or an exam controller can
    const ok = (await verify(actor("admin_staff", U.stranger, "exam_controller"))) as { count: number };
    expect(ok.count).toBeGreaterThan(0);
    expect(await verified()).toBe(ok.count);
  });
});
