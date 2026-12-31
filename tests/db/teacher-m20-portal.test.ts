import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 20 on one database with Modules 3-10, 19 and 28. Synthetic data only. Who a teacher may work with (class, subject, student, campus),
 * the teacher reads, and the lesson-plan workflow, including direct attempts to reach a class, student or campus that is not theirs.
 */
type Any = ReturnType<typeof JSON.parse>;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const CT = id("b", 81), MT = id("b", 82), SCOPED = id("b", 83), STRANGER = id("b", 84), OFFICE_N = id("b", 85), OFFICE_ALL = id("b", 86), PAR = id("b", 87), TB = id("b", 88);
const SES = id("f", 1), CLS = id("f", 2), SEC = id("f", 3), SEC2 = id("f", 4), MATH = id("f", 5), SCI = id("f", 6), TERM = id("f", 7);
const ST = { CT: id("f", 11), MT: id("f", 12), SCOPED: id("f", 13), STRANGER: id("f", 14), TB: id("f", 15) };
const plus = (d: number) => new Date(Date.now() + 330 * 60_000 + d * 86_400_000).toISOString().slice(0, 10);

let db: PGlite, rpc: Rpc;
const A = T.A;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const plan = (over: Record<string, unknown> = {}) => ({ p_id: null, p_section_id: SEC, p_subject_id: MATH, p_plan_date: plus(1), p_period_no: 2, p_title: "Fractions", p_objectives: "Add unlike fractions", p_activities: "Group work", p_resources: null, p_homework_note: null, p_expected_version: null, ...over });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${CT}'), ('${MT}'), ('${SCOPED}'), ('${STRANGER}'), ('${OFFICE_N}'), ('${OFFICE_ALL}'), ('${PAR}'), ('${TB}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${id("d", 81)}', '${A}', '${CT}', 'teacher', 'active'), ('${id("d", 82)}', '${A}', '${MT}', 'teacher', 'active'), ('${id("d", 83)}', '${A}', '${SCOPED}', 'teacher', 'active'),
      ('${id("d", 84)}', '${A}', '${STRANGER}', 'teacher', 'active'), ('${id("d", 85)}', '${A}', '${OFFICE_N}', 'admin_staff', 'active'), ('${id("d", 86)}', '${A}', '${OFFICE_ALL}', 'principal', 'active'),
      ('${id("d", 87)}', '${A}', '${PAR}', 'parent', 'active'), ('${id("d", 88)}', '${T.B}', '${TB}', 'teacher', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${A}', '${id("d", 85)}', 'campus', '${C.north}'), ('${A}', '${id("d", 83)}', 'campus', '${C.main}');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SES}', '${A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.classes (id, tenant_id, name, code) values ('${CLS}', '${A}', 'Class 5', 'C5');
    insert into public.sections (id, tenant_id, class_id, name) values ('${SEC}', '${A}', '${CLS}', 'A'), ('${SEC2}', '${A}', '${CLS}', 'B');
    insert into public.subjects (id, tenant_id, name, code) values ('${MATH}', '${A}', 'Mathematics', 'MATH'), ('${SCI}', '${A}', 'Science', 'SCI');
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values
      ('${ST.CT}', '${A}', '${CT}', 'T-1', 'Synthetic Class Teacher'), ('${ST.MT}', '${A}', '${MT}', 'T-2', 'Synthetic Maths Teacher'),
      ('${ST.SCOPED}', '${A}', '${SCOPED}', 'T-3', 'Synthetic Main Campus Teacher'), ('${ST.STRANGER}', '${A}', '${STRANGER}', 'T-4', 'Synthetic Other Section Teacher');
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('${ST.TB}', '${T.B}', '${TB}', 'TB-1', 'Synthetic B Teacher');
    insert into public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, subject_id, is_class_teacher) values
      ('${A}', '${SES}', '${ST.CT}', '${SEC}', null, true), ('${A}', '${SES}', '${ST.MT}', '${SEC}', '${MATH}', false),
      ('${A}', '${SES}', '${ST.SCOPED}', '${SEC}', '${SCI}', false), ('${A}', '${SES}', '${ST.STRANGER}', '${SEC2}', '${MATH}', false);
    update public.students set guardian_name = 'Synthetic Guardian', guardian_phone = '+919800000081' where tenant_id = '${A}' and id in ('${stu(1)}', '${stu(2)}', '${stu(13)}');
    insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values
      ('${A}', '${stu(1)}', '${SES}', '${CLS}', '${SEC}', 1), ('${A}', '${stu(2)}', '${SES}', '${CLS}', '${SEC}', 2), ('${A}', '${stu(13)}', '${SES}', '${CLS}', '${SEC}', 3), ('${A}', '${stu(3)}', '${SES}', '${CLS}', '${SEC2}', 1);
    insert into public.timetable_slots (id, tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no, room_label) values
      ('${id("f", 31)}', '${A}', '${SES}', '${SEC}', '${MATH}', '${ST.MT}', 1, 1, 'R1'), ('${id("f", 32)}', '${A}', '${SES}', '${SEC}', '${MATH}', '${ST.MT}', 2, 3, 'R1'), ('${id("f", 33)}', '${A}', '${SES}', '${SEC}', '${SCI}', '${ST.SCOPED}', 1, 2, 'R2');
    insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id, reason) values ('${A}', '${id("f", 33)}', '${plus(0)}', '${ST.SCOPED}', '${ST.MT}', 'sick');
    insert into public.exam_terms (id, tenant_id, academic_session_id, name, term_code, status, starts_on) values ('${TERM}', '${A}', '${SES}', 'Half-yearly', 'HY', 'marks_entry', '${plus(-5)}');
    insert into public.exam_schedules (id, tenant_id, exam_term_id, class_id, subject_id, exam_date) values ('${id("f", 41)}', '${A}', '${TERM}', '${CLS}', '${MATH}', '${plus(-3)}'), ('${id("f", 42)}', '${A}', '${TERM}', '${CLS}', '${SCI}', '${plus(-2)}');
    insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, internal_marks, total_marks, grade) values
      ('${A}', '${id("f", 41)}', '${SEC}', '${stu(1)}', 60, 15, 75, 'B'), ('${A}', '${id("f", 41)}', '${SEC}', '${stu(2)}', 70, 18, 88, 'A'), ('${A}', '${id("f", 42)}', '${SEC}', '${stu(1)}', 50, 10, 60, 'C');
    insert into public.attendance_sessions (id, tenant_id, academic_session_id, section_id, attendance_date, mode, status) values ('${id("f", 20)}', '${A}', '${SES}', '${SEC}', '${plus(0)}', 'daily', 'submitted');
    insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status) values ('${A}', '${id("f", 20)}', '${stu(1)}', 'present'), ('${A}', '${id("f", 20)}', '${stu(2)}', 'absent');
    insert into auth.users (id) values ('${id("b", 89)}');
    insert into public.student_leave_requests (tenant_id, student_id, requested_by, from_date, to_date, reason, status, decided_by, decided_at) values ('${A}', '${stu(2)}', '${id("b", 89)}', '${plus(0)}', '${plus(1)}', 'Fever', 'approved', '${OFFICE_ALL}', now());
  `);
}, 300_000);

describe("who counts as a teacher", () => {
  it("only an active teacher membership with a staff profile may use the teacher reads", async () => {
    for (const who of [OFFICE_ALL, OFFICE_N, PAR]) expect(await code(t("teacher_classes_v1", who))).toBe("42501");
    expect(await code(t("teacher_classes_v1", TB))).toBe("42501");           // a teacher of another school, asked in this one
    await db.exec(`update public.tenant_memberships set status = 'suspended' where user_id = '${STRANGER}'`);
    expect(await code(t("teacher_classes_v1", STRANGER))).toBe("42501");
    await db.exec(`update public.tenant_memberships set status = 'active' where user_id = '${STRANGER}'`);
    await db.exec(`update public.staff_profiles set status = 'exited' where id = '${ST.STRANGER}'`);
    expect(await code(t("teacher_classes_v1", STRANGER))).toBe("42501");
    await db.exec(`update public.staff_profiles set status = 'active' where id = '${ST.STRANGER}'`);
  });
});

describe("my classes and roster", () => {
  it("lists only the sections the teacher is assigned to, with subjects and the number of students they may see", async () => {
    const ct = await t("teacher_classes_v1", CT);
    expect(ct.items.map((x: Any) => x.label)).toEqual(["Class 5 A"]);
    expect(ct.items[0].is_class_teacher).toBe(true); expect(Number(ct.items[0].student_count)).toBe(3);
    const mt = await t("teacher_classes_v1", MT);
    expect(mt.items[0].subjects.map((s: Any) => s.name)).toEqual(["Mathematics"]); expect(mt.items[0].is_class_teacher).toBe(false);
    expect((await t("teacher_classes_v1", STRANGER)).items.map((x: Any) => x.label)).toEqual(["Class 5 B"]);
  });
  it("a campus-scoped teacher sees the student count of their campus only (student 13 is at the north campus)", async () => {
    expect(Number((await t("teacher_classes_v1", SCOPED)).items[0].student_count)).toBe(2);
  });
  it("shows the roster with the day's roll call and approved leave; contact details only to the class teacher", async () => {
    const r = await t("teacher_roster_v1", CT, { p_section_id: SEC });
    expect(r.is_class_teacher).toBe(true); expect(r.items.map((x: Any) => x.student_id)).toEqual([stu(1), stu(2), stu(13)]);
    const s2 = r.items.find((x: Any) => x.student_id === stu(2));
    expect(s2.attendance_today).toBe("absent"); expect(s2.on_approved_leave).toBe(true); expect(s2.guardian_phone).toBe("+919800000081");
    const m = await t("teacher_roster_v1", MT, { p_section_id: SEC });
    expect(m.is_class_teacher).toBe(false); expect(m.items.every((x: Any) => x.guardian_phone === null && x.guardian_name === null)).toBe(true);
  });
  it("refuses a section the teacher does not teach, however the id is chosen", async () => {
    expect(await code(t("teacher_roster_v1", STRANGER, { p_section_id: SEC }))).toBe("42501");
    expect(await code(t("teacher_roster_v1", CT, { p_section_id: SEC2 }))).toBe("42501");
    expect(await code(t("teacher_roster_v1", CT, { p_section_id: id("9", 1) }))).toBe("42501");
  });
  it("a campus-scoped teacher does not get students of another campus in the roster", async () => {
    const r = await t("teacher_roster_v1", SCOPED, { p_section_id: SEC });
    expect(r.items.map((x: Any) => x.student_id)).toEqual([stu(1), stu(2)]);
  });
});

describe("a student's record", () => {
  it("shows the basic record with attendance and marks; a subject teacher sees only their subject's marks", async () => {
    const ct = await t("teacher_student_v1", CT, { p_student_id: stu(1) });
    expect(ct.student.full_name).toBe("Synthetic 1"); expect(ct.marks.map((m: Any) => m.subject).sort()).toEqual(["Mathematics", "Science"]);
    expect(Number(ct.attendance_30d.marked)).toBe(1);
    const mt = await t("teacher_student_v1", MT, { p_student_id: stu(1) });
    expect(mt.marks.map((m: Any) => m.subject)).toEqual(["Mathematics"]); expect(mt.student.guardian_phone).toBeNull();
  });
  it("never carries fee, medical or custody data", async () => {
    const r = await t("teacher_student_v1", CT, { p_student_id: stu(1) });
    expect(Object.keys(r).sort()).toEqual(["attendance_30d", "is_class_teacher", "marks", "open_leave", "student"]);
    expect(JSON.stringify(r)).not.toMatch(/medical|fee|custody|allerg/i);
  });
  it("refuses a student outside the teacher's sections, another campus, another school, and an unknown id", async () => {
    expect(await code(t("teacher_student_v1", CT, { p_student_id: stu(3) }))).toBe("42501");           // enrolled in section B
    expect(await code(t("teacher_student_v1", STRANGER, { p_student_id: stu(1) }))).toBe("42501");
    expect(await code(t("teacher_student_v1", SCOPED, { p_student_id: stu(13) }))).toBe("42501");      // north campus, teacher works at main
    expect(await code(t("teacher_student_v1", CT, { p_student_id: "a0000001-0000-4000-8000-0000000000f1".replace("a0000001", "b0000001") }))).toBe("42501");
    expect(await code(t("teacher_student_v1", CT, { p_student_id: id("9", 2) }))).toBe("42501");
  });
});

describe("timetable and marks progress", () => {
  it("shows the teacher's own week with cover given, and the periods someone covered", async () => {
    const mt = await t("teacher_timetable_v1", MT, { p_on: plus(0) });
    expect(mt.slots.map((s: Any) => `${s.day_of_week}-${s.period_no}`).sort()).toEqual(["1-1", "2-3"]);
    expect(mt.cover_given).toHaveLength(1); expect(mt.cover_given[0].subject).toBe("Science");
    const sc = await t("teacher_timetable_v1", SCOPED, { p_on: plus(0) });
    expect(sc.slots).toHaveLength(1); expect(sc.covered_by_other[0].substitute).toBe("Synthetic Maths Teacher");
    expect((await t("teacher_timetable_v1", STRANGER)).slots).toHaveLength(0);
  });
  it("reports marks-entry progress only for the subjects and sections the teacher teaches", async () => {
    const mt = await t("teacher_marks_status_v1", MT);
    expect(mt.items).toHaveLength(1); expect(mt.items[0].subject).toBe("Mathematics"); expect(Number(mt.items[0].entered)).toBe(2); expect(Number(mt.items[0].students)).toBe(3);
    const ct = await t("teacher_marks_status_v1", CT);
    expect(ct.items.map((x: Any) => x.subject).sort()).toEqual(["Mathematics", "Science"]);
    expect((await t("teacher_marks_status_v1", STRANGER)).items.map((x: Any) => x.label)).toEqual(["Class 5 B"]);
  });
});

describe("authorization used by homework and marks entry", () => {
  it("a subject teacher may act only for their subject; the class teacher for every subject of the class", async () => {
    const ok = async (who: string, sec: string, sub: string | null) => (await t("teacher_authorize_v1", who, { p_session_id: SES, p_section_id: sec, p_subject_id: sub })).allowed;
    expect(await ok(MT, SEC, MATH)).toBe(true); expect(await ok(MT, SEC, SCI)).toBe(false); expect(await ok(MT, SEC2, MATH)).toBe(false);
    expect(await ok(CT, SEC, SCI)).toBe(true); expect(await ok(STRANGER, SEC, MATH)).toBe(false);
    expect(await ok(OFFICE_ALL, SEC, MATH)).toBe(false); expect(await ok(PAR, SEC, null)).toBe(false);
  });
});

describe("students a teacher may not write marks for", () => {
  it("lists the students outside the teacher's sections or campus, and everyone for a non-teacher", async () => {
    const ids = [stu(1), stu(13), stu(3), id("9", 3)];
    expect((await t("teacher_blocked_students_v1", CT, { p_student_ids: ids })).sort()).toEqual([stu(3), id("9", 3)].sort());
    expect((await t("teacher_blocked_students_v1", SCOPED, { p_student_ids: ids })).sort()).toEqual([stu(13), stu(3), id("9", 3)].sort());
    expect((await t("teacher_blocked_students_v1", OFFICE_ALL, { p_student_ids: [stu(1)] }))).toEqual([stu(1)]);
  });
});

describe("lesson plans", () => {
  let p1: Any;
  it("a teacher drafts a plan for a class and subject they teach; others are refused", async () => {
    p1 = await t("teacher_lesson_plan_save_v1", MT, plan());
    expect(p1.status).toBe("draft"); expect(p1.version).toBe(1);
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_subject_id: SCI })))).toBe("42501");          // not their subject
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_section_id: SEC2 })))).toBe("42501");         // not their section
    expect(await code(t("teacher_lesson_plan_save_v1", PAR, plan()))).toBe("42501");
    expect(await code(t("teacher_lesson_plan_save_v1", OFFICE_ALL, plan()))).toBe("42501");
  });
  it("validates the form", async () => {
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_title: " " })))).toBe("22023");
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_objectives: "" })))).toBe("22023");
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_plan_date: plus(-90) })))).toBe("22023");
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_period_no: 13 })))).toBe("22023");
  });
  it("only the author can see, edit, submit or delete it, and edits detect a stale version", async () => {
    expect((await t("teacher_lesson_plan_list_v1", MT)).items).toHaveLength(1);
    expect((await t("teacher_lesson_plan_list_v1", CT)).items).toHaveLength(0);
    for (const fn of ["teacher_lesson_plan_submit_v1", "teacher_lesson_plan_delete_v1"]) expect(await code(t(fn, CT, { p_id: p1.id }))).toBe("P0404");
    expect(await code(t("teacher_lesson_plan_save_v1", CT, plan({ p_id: p1.id })))).toBe("P0404");
    const u = await t("teacher_lesson_plan_save_v1", MT, plan({ p_id: p1.id, p_title: "Fractions, part 2", p_expected_version: 1 }));
    expect(u.version).toBe(2); expect(u.title).toBe("Fractions, part 2");
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_id: p1.id, p_expected_version: 1 })))).toBe("P0409");
    p1 = u;
  });
  it("submit is idempotent; a submitted plan is locked for editing and deleting", async () => {
    const s = await t("teacher_lesson_plan_submit_v1", MT, { p_id: p1.id });
    expect(s.status).toBe("submitted"); expect((await t("teacher_lesson_plan_submit_v1", MT, { p_id: p1.id })).version).toBe(s.version);
    expect(await code(t("teacher_lesson_plan_save_v1", MT, plan({ p_id: p1.id })))).toBe("P0409");
    expect(await code(t("teacher_lesson_plan_delete_v1", MT, { p_id: p1.id }))).toBe("P0409");
  });
  it("the school office reviews within its campus scope; a teacher or a parent cannot; a return needs a reason", async () => {
    expect((await t("lesson_plan_review_list_v1", OFFICE_ALL)).items).toHaveLength(1);
    expect((await t("lesson_plan_review_list_v1", OFFICE_N)).items).toHaveLength(1);       // the section has a student at the north campus
    expect((await t("lesson_plan_review_list_v1", MT)).items).toHaveLength(0);
    expect((await t("lesson_plan_review_list_v1", PAR)).items).toHaveLength(0);
    expect(await code(t("lesson_plan_decide_v1", MT, { p_id: p1.id, p_decision: "approved" }))).toBe("42501");
    expect(await code(t("lesson_plan_decide_v1", PAR, { p_id: p1.id, p_decision: "approved" }))).toBe("42501");
    expect(await code(t("lesson_plan_decide_v1", OFFICE_ALL, { p_id: p1.id, p_decision: "returned" }))).toBe("22023");
    expect(await code(t("lesson_plan_decide_v1", OFFICE_ALL, { p_id: p1.id, p_decision: "maybe" }))).toBe("22023");
  });
  it("a returned plan can be fixed and sent again; approval notifies the teacher and is audited", async () => {
    const r = await t("lesson_plan_decide_v1", OFFICE_ALL, { p_id: p1.id, p_decision: "returned", p_note: "Add an assessment step" });
    expect(r.status).toBe("returned"); expect(r.review_note).toBe("Add an assessment step");
    const e = await t("teacher_lesson_plan_save_v1", MT, plan({ p_id: p1.id, p_activities: "Group work and exit ticket" }));
    expect(e.status).toBe("returned");                                    // still returned until it is sent again
    await t("teacher_lesson_plan_submit_v1", MT, { p_id: p1.id });
    const a = await t("lesson_plan_decide_v1", OFFICE_N, { p_id: p1.id, p_decision: "approved" });
    expect(a.status).toBe("approved");
    expect((await t("lesson_plan_decide_v1", OFFICE_N, { p_id: p1.id, p_decision: "approved" })).status).toBe("approved");   // repeat is harmless
    expect(await code(t("lesson_plan_decide_v1", OFFICE_N, { p_id: p1.id, p_decision: "returned", p_note: "too late" }))).toBe("P0409");
    expect(await q(`select 1 from public.in_app_notifications where tenant_id = $1 and user_id = $2 and title like 'Lesson plan %'`, [A, MT])).toHaveLength(2);
    const actions = (await q<{ action: string }>(`select action from public.dpdp_audit_logs where tenant_id = $1 and resource_type = 'lesson_plan' order by created_at`, [A])).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(["teacher.lesson_plan.create", "teacher.lesson_plan.submit", "lesson_plan.returned", "lesson_plan.approved"]));
  });
  it("a scoped office cannot review plans of a section with no student at its campus", async () => {
    await db.exec(`update public.student_campus_placements set valid_to = '2026-05-01' where tenant_id = '${A}' and student_id = '${stu(13)}' and valid_to is null`);
    const p = await t("teacher_lesson_plan_save_v1", MT, plan({ p_title: "Decimals" }));
    await t("teacher_lesson_plan_submit_v1", MT, { p_id: p.id });
    expect((await t("lesson_plan_review_list_v1", OFFICE_N)).items).toHaveLength(0);
    expect(await code(t("lesson_plan_decide_v1", OFFICE_N, { p_id: p.id, p_decision: "approved" }))).toBe("42501");
    expect((await t("lesson_plan_review_list_v1", OFFICE_ALL)).items).toHaveLength(1);
  });
  it("a draft can be deleted by its author", async () => {
    const d = await t("teacher_lesson_plan_save_v1", MT, plan({ p_title: "Scratch plan" }));
    expect((await t("teacher_lesson_plan_delete_v1", MT, { p_id: d.id })).deleted).toBe(true);
  });
});

describe("tables and functions are closed to the browser role", () => {
  it("lesson_plans has forced RLS and no write grant for logged-in users; every teacher function is service-role only", async () => {
    const rls = await q<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.lesson_plans'::regclass`);
    expect(rls[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    expect((await q(`select has_table_privilege('authenticated', 'public.lesson_plans', 'insert') as i, has_table_privilege('authenticated', 'public.lesson_plans', 'update') as u`))[0]).toEqual({ i: false, u: false });
    const fns = await q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('service_role', p.oid, 'execute') as svc
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'teacher\\_%' escape '\\' or p.proname like 'lesson\\_plan\\_%' escape '\\')`);
    expect(fns.length).toBeGreaterThanOrEqual(11);
    for (const f of fns) expect({ f: f.proname, anon: f.anon, auth: f.auth, svc: f.svc }).toEqual({ f: f.proname, anon: false, auth: false, svc: true });
  });
});
