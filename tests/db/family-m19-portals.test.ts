import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U, C } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 19 on one database with Module 28 (campuses). Synthetic data only. The family access rule, the child-scoped reads and the
 * student leave workflow, including direct attempts to read another child's records and a campus the person may not act on.
 */
type Any = ReturnType<typeof JSON.parse>;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const P1 = id("b", 71), P2 = id("b", 72), S1U = id("b", 73), S3U = id("b", 74), OFFICE_N = id("b", 75), CT = id("b", 76), OTHER_T = id("b", 77);
const SES = id("f", 1), CLS = id("f", 2), SEC = id("f", 3), SUB = id("f", 4), STAFF_CT = id("f", 5), STAFF_O = id("f", 6), TERM = id("f", 7);
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const plus = (d: number) => new Date(Date.now() + 330 * 60_000 + d * 86_400_000).toISOString().slice(0, 10);

let db: PGlite, rpc: Rpc;
const A = T.A;
const fam = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const kids = async (actor: string) => ((await fam("family_children_v1", actor)) as Any).children.map((c: Any) => c.student_id) as string[];

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${P1}'), ('${P2}'), ('${S1U}'), ('${S3U}'), ('${OFFICE_N}'), ('${CT}'), ('${OTHER_T}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${id("d", 71)}', '${A}', '${P1}', 'parent', 'active'), ('${id("d", 72)}', '${A}', '${P2}', 'parent', 'active'),
      ('${id("d", 73)}', '${A}', '${S1U}', 'student', 'active'), ('${id("d", 74)}', '${A}', '${S3U}', 'student', 'active'),
      ('${id("d", 75)}', '${A}', '${OFFICE_N}', 'admin_staff', 'active'),
      ('${id("d", 76)}', '${A}', '${CT}', 'teacher', 'active'), ('${id("d", 77)}', '${A}', '${OTHER_T}', 'teacher', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${A}', '${id("d", 75)}', 'campus', '${C.north}');
    update public.students set user_id = '${S1U}' where id = '${stu(1)}';
    update public.students set user_id = '${S3U}' where id = '${stu(13)}';
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${id("4", 71)}', '${A}', '${P1}', 'Synthetic Guardian One', '+919800000071'), ('${id("4", 72)}', '${A}', '${P2}', 'Synthetic Guardian Two', '+919800000072');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values
      ('${A}', '${stu(1)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(2)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(13)}', '${id("4", 72)}', 'mother', true);
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SES}', '${A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.classes (id, tenant_id, name, code) values ('${CLS}', '${A}', 'Class 5', 'C5');
    insert into public.sections (id, tenant_id, class_id, name) values ('${SEC}', '${A}', '${CLS}', 'A');
    insert into public.subjects (id, tenant_id, name, code) values ('${SUB}', '${A}', 'Mathematics', 'MATH');
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values
      ('${STAFF_CT}', '${A}', '${CT}', 'T-1', 'Synthetic Class Teacher'), ('${STAFF_O}', '${A}', '${OTHER_T}', 'T-2', 'Synthetic Other Teacher');
    insert into public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, is_class_teacher) values ('${A}', '${SES}', '${STAFF_CT}', '${SEC}', true);
    insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id) values
      ('${A}', '${stu(1)}', '${SES}', '${CLS}', '${SEC}'), ('${A}', '${stu(2)}', '${SES}', '${CLS}', '${SEC}'), ('${A}', '${stu(13)}', '${SES}', '${CLS}', '${SEC}');
    insert into public.timetable_slots (tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no, room_label)
      select '${A}', '${SES}', '${SEC}', '${SUB}', '${STAFF_CT}', d, 1, 'R1' from generate_series(1, 6) d;
    insert into public.exam_terms (id, tenant_id, academic_session_id, name, term_code, status, starts_on) values ('${TERM}', '${A}', '${SES}', 'Half-yearly', 'HY', 'scheduled', '${plus(10)}');
    insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id, exam_date) values ('${A}', '${TERM}', '${CLS}', '${SUB}', '${plus(12)}');
    insert into public.attendance_sessions (id, tenant_id, academic_session_id, section_id, attendance_date, mode, status) values
      ('${id("f", 20)}', '${A}', '${SES}', '${SEC}', '${plus(-1)}', 'daily', 'submitted'), ('${id("f", 21)}', '${A}', '${SES}', '${SEC}', '${plus(-2)}', 'daily', 'submitted');
    insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status) values
      ('${A}', '${id("f", 20)}', '${stu(1)}', 'present'), ('${A}', '${id("f", 21)}', '${stu(1)}', 'absent'), ('${A}', '${id("f", 20)}', '${stu(2)}', 'present');
  `);
}, 300_000);

describe("who is my child", () => {
  it("a parent sees exactly the linked children; a student sees only themself; siblings of another family never appear", async () => {
    expect((await kids(P1)).sort()).toEqual([stu(1), stu(2)].sort());
    expect(await kids(P2)).toEqual([stu(13)]);
    expect(await kids(S1U)).toEqual([stu(1)]);
  });
  it("each child carries the access the school allows and the campus placement", async () => {
    const r = await fam("family_children_v1", P1);
    expect(r.role).toBe("parent"); expect(r.guardian.full_name).toBe("Synthetic Guardian One");
    const c1 = r.children.find((c: Any) => c.student_id === stu(1));
    expect(c1.access.attendance).toBe(true); expect(c1.campus_name).toBeTruthy(); expect(c1.relationship).toBe("father");
  });
  it("staff and strangers are not family: no portal data and no children", async () => {
    expect(await code(fam("family_children_v1", U.teacher))).toBe("42501");
    expect(await code(fam("family_children_v1", U.pA))).toBe("42501");
    expect(await code(fam("family_children_v1", id("b", 99)))).toBe("42501");
  });
  it("authorize says no for a child that is not theirs, whatever id the request carries", async () => {
    expect((await fam("family_authorize_v1", P1, { p_student_id: stu(1), p_category: "attendance" })).allowed).toBe(true);
    expect((await fam("family_authorize_v1", P1, { p_student_id: stu(13), p_category: "attendance" })).allowed).toBe(false);
    expect((await fam("family_authorize_v1", S1U, { p_student_id: stu(2), p_category: "basic" })).allowed).toBe(false);
    expect((await fam("family_authorize_v1", S1U, { p_student_id: stu(1), p_category: "basic" })).mode).toBe("self");
    expect(await code(fam("family_authorize_v1", P1, { p_student_id: stu(1), p_category: "nonsense" }))).toBe("22023");
  });
});

describe("child-scoped reads", () => {
  it("overview: attendance, timetable, next exam; no other child's numbers", async () => {
    const o = await fam("family_overview_v1", P1, { p_student_id: stu(1), p_today: today() });
    expect(o.student.full_name).toBe("Synthetic 1");
    expect(o.attendance).toMatchObject({ present: 1, absent: 1, pct: 50 });
    expect(o.next_exam.subject).toBe("Mathematics");
    const two = await fam("family_overview_v1", P1, { p_student_id: stu(2), p_today: today() });
    expect(two.attendance.present).toBe(1); expect(two.attendance.absent).toBe(0);
  });
  it("timetable and exam schedule come from the child's own section and class", async () => {
    const t = await fam("family_timetable_v1", S1U, { p_student_id: stu(1) });
    expect(t.enrolled).toBe(true); expect(t.slots).toHaveLength(6); expect(t.slots[0]).toMatchObject({ subject: "Mathematics", teacher: "Synthetic Class Teacher", room: "R1" });
    const e = await fam("family_exams_v1", P1, { p_student_id: stu(2) });
    expect(e.terms[0].name).toBe("Half-yearly"); expect(e.terms[0].schedule[0].subject).toBe("Mathematics");
  });
  it("a parent cannot read another family's child by swapping the id, on any read", async () => {
    for (const fn of ["family_overview_v1", "family_timetable_v1", "family_exams_v1", "family_leave_list_v1"]) {
      expect(await code(fam(fn, P1, { p_student_id: stu(13) })), fn).toBe("42501");
      expect(await code(fam(fn, S1U, { p_student_id: stu(2) })), `${fn} as student`).toBe("42501");
    }
  });
  it("a child with no enrolment gets an honest empty answer, not another child's timetable", async () => {
    const t = await fam("family_timetable_v1", P2, { p_student_id: stu(13) });
    expect(t.enrolled).toBe(true);
    await db.exec(`update public.student_enrollments set enrollment_status = 'withdrawn' where student_id = '${stu(13)}'`);
    expect((await fam("family_timetable_v1", P2, { p_student_id: stu(13) })).enrolled).toBe(false);
    await db.exec(`update public.student_enrollments set enrollment_status = 'enrolled' where student_id = '${stu(13)}'`);
  });
  it("removing the guardian link removes access at once", async () => {
    await db.exec(`delete from public.student_guardians where student_id = '${stu(2)}' and guardian_id = '${id("4", 71)}'`);
    expect(await kids(P1)).toEqual([stu(1)]);
    expect(await code(fam("family_overview_v1", P1, { p_student_id: stu(2) }))).toBe("42501");
    await db.exec(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ('${A}', '${stu(2)}', '${id("4", 71)}', 'father', true)`);
  });
});


// On the integration line the real Module 4 function is installed. A stand-in test sets it aside, installs the stand-in, and puts the real one back afterwards.
const FAM_SIG = "private.fam_access_reason(uuid, uuid, uuid, text, text)";
const realM4 = async () => (await db.query<{ n: number }>(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'fam_access_reason'`)).rows[0]!.n > 0;
let setAside = false;
const installStandIn = async (sql: string) => { setAside = await realM4(); if (setAside) await db.exec(`alter function ${FAM_SIG} rename to fam_access_reason_real`); await db.exec(sql); };
const removeStandIn = async () => { await db.exec(`drop function ${FAM_SIG}`); if (setAside) await db.exec(`alter function private.fam_access_reason_real(uuid, uuid, uuid, text, text) rename to fam_access_reason`); setAside = false; };
describe("Module 4 rules, when Module 4 is installed", () => {
  // A stand-in with Module 4's contract: private.fam_access_reason(tenant, student, guardian, category, mode) -> 'allowed' or a reason.
  it("a restriction on one category hides that category only; a blanket restriction hides the child; a failing check denies", async () => {
    await installStandIn(`create function private.fam_access_reason(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text) returns text language plpgsql stable as $$
      begin
        if current_setting('m4.fail', true) = '1' then raise exception 'module 4 is down'; end if;
        if p_student = '${stu(2)}'::uuid and p_category = 'basic' then return 'restricted_by_order'; end if;
        if p_student = '${stu(1)}'::uuid and p_category = 'attendance' then return 'category_not_granted'; end if;
        return 'allowed';
      end $$;`);
    const r = await fam("family_children_v1", P1);
    expect(r.children.map((c: Any) => c.student_id)).toEqual([stu(1)]);              // stu(2) is under a custody order: not shown
    expect(r.paused).toBe(1);                                                        // the parent is told something is paused, not what
    expect(r.children[0].access.attendance).toBe(false); expect(r.children[0].access.timetable).toBe(true);
    expect(await code(fam("family_leave_list_v1", P1, { p_student_id: stu(1) }))).toBe("42501");
    expect((await fam("family_timetable_v1", P1, { p_student_id: stu(1) })).enrolled).toBe(true);
    expect((await fam("family_overview_v1", P1, { p_student_id: stu(1), p_today: today() })).attendance).toBeNull();   // the section is simply absent
    expect(await code(fam("family_overview_v1", P1, { p_student_id: stu(2) }))).toBe("42501");
    // The student's own record is never subject to guardian restrictions.
    expect((await fam("family_overview_v1", S1U, { p_student_id: stu(1), p_today: today() })).attendance).not.toBeNull();
    await db.exec(`select set_config('m4.fail', '1', false)`);
    expect(await kids(P1)).toEqual([]);                                              // fail closed
    await db.exec(`select set_config('m4.fail', '0', false)`); await removeStandIn();
    expect((await kids(P1)).length).toBe(2);
  });
});

describe("student leave: a guardian asks, the school decides", () => {
  let leave: Any;
  it("a guardian asks for leave; the same key is a replay, a different range with the same key is refused", async () => {
    leave = await fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(2), p_to: plus(3), p_reason: "Family function", p_idempotency_key: "k1" });
    expect(leave).toMatchObject({ status: "pending", days: 2, replayed: false });
    expect((await fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(2), p_to: plus(3), p_reason: "Family function", p_idempotency_key: "k1" })).replayed).toBe(true);
    expect(await code(fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(5), p_to: plus(6), p_reason: "Another", p_idempotency_key: "k1" }))).toBe("P0409");
    expect(Number((await q<{ n: string }>(`select count(*) n from public.student_leave_requests`))[0]!.n)).toBe(1);
  });
  it("validates: dates, length, reason; overlapping days; not for a child that is not theirs; a student cannot ask", async () => {
    expect(await code(fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(4), p_to: plus(2), p_reason: "Backwards" }))).toBe("22023");
    expect(await code(fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(-30), p_to: plus(-29), p_reason: "Too old" }))).toBe("22023");
    expect(await code(fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(20), p_to: plus(21), p_reason: " " }))).toBe("22023");
    expect(await code(fam("family_leave_create_v1", P1, { p_student_id: stu(1), p_from: plus(3), p_to: plus(4), p_reason: "Overlaps" }))).toBe("P0409");
    expect(await code(fam("family_leave_create_v1", P1, { p_student_id: stu(13), p_from: plus(2), p_to: plus(3), p_reason: "Not mine" }))).toBe("42501");
    expect(await code(fam("family_leave_create_v1", S1U, { p_student_id: stu(1), p_from: plus(20), p_to: plus(21), p_reason: "Student" }))).toBe("42501");
  });
  it("the child sees it (read only); another family does not", async () => {
    expect((await fam("family_leave_list_v1", S1U, { p_student_id: stu(1) })).items).toHaveLength(1);
    expect((await fam("family_leave_list_v1", P1, { p_student_id: stu(1) })).items[0].reason).toBe("Family function");
    expect(await code(fam("family_leave_list_v1", P2, { p_student_id: stu(1) }))).toBe("42501");
  });
  it("only the office within its campus, or the class teacher, can review; others see nothing and cannot decide", async () => {
    const north = await fam("family_leave_review_list_v1", OFFICE_N);
    expect(north.items).toHaveLength(0);                                              // stu(1) is at main; this office works at north
    expect(await code(fam("family_leave_decide_v1", OFFICE_N, { p_id: leave.id, p_decision: "approved" }))).toBe("42501");
    expect(await code(fam("family_leave_decide_v1", OTHER_T, { p_id: leave.id, p_decision: "approved" }))).toBe("42501");
    expect(await code(fam("family_leave_decide_v1", P1, { p_id: leave.id, p_decision: "approved" }))).toBe("42501");
    expect((await fam("family_leave_review_list_v1", CT)).items).toHaveLength(1);
    expect((await fam("family_leave_review_list_v1", U.cpMain)).items).toHaveLength(1);
    expect((await fam("family_leave_review_list_v1", U.pA)).items[0]).toMatchObject({ student_name: "Synthetic 1", class_label: "5" });
  });
  it("the class teacher decides once; a repeat is a replay; the guardian is told; a decided request cannot be cancelled or changed", async () => {
    const d = await fam("family_leave_decide_v1", CT, { p_id: leave.id, p_decision: "approved", p_note: "Take care" });
    expect(d).toMatchObject({ status: "approved", replayed: false, decision_note: "Take care" });
    expect((await fam("family_leave_decide_v1", CT, { p_id: leave.id, p_decision: "approved" })).replayed).toBe(true);
    expect(await code(fam("family_leave_decide_v1", CT, { p_id: leave.id, p_decision: "rejected" }))).toBe("P0409");
    expect(await code(fam("family_leave_cancel_v1", P1, { p_id: leave.id }))).toBe("P0409");
    const n = await q<{ title: string; action_url: string }>(`select title, action_url from public.in_app_notifications where tenant_id=$1 and user_id=$2`, [A, P1]);
    expect(n.map((x) => x.title)).toContain("Leave approved for Synthetic 1");
    expect(n[0]!.action_url).toBe("/portal/parent/leave");
    expect(Number((await q<{ n: number }>(`select count(*) n from public.dpdp_audit_logs where action like 'family.leave.%'`))[0]!.n)).toBe(2);
  });
  it("a pending request can be cancelled only by the person who asked, and only while they may see the child", async () => {
    const l2 = await fam("family_leave_create_v1", P1, { p_student_id: stu(2), p_from: plus(30), p_to: plus(30), p_reason: "Medical visit" });
    expect(await code(fam("family_leave_cancel_v1", P2, { p_id: l2.id }))).toBe("42501");
    expect((await fam("family_leave_cancel_v1", P1, { p_id: l2.id })).status).toBe("cancelled");
    expect((await fam("family_leave_cancel_v1", P1, { p_id: l2.id })).replayed).toBe(true);
    // cancelled days are free again
    expect((await fam("family_leave_create_v1", P1, { p_student_id: stu(2), p_from: plus(30), p_to: plus(30), p_reason: "Medical visit again" })).status).toBe("pending");
  });
  it("a suspended campus is read-only for decisions; the principal of another school cannot see the request", async () => {
    await db.exec(`update public.campuses set status = 'suspended' where id = '${C.north}'`);
    const l3 = await fam("family_leave_create_v1", P2, { p_student_id: stu(13), p_from: plus(8), p_to: plus(8), p_reason: "Wedding" });
    expect(await code(fam("family_leave_decide_v1", OFFICE_N, { p_id: l3.id, p_decision: "approved" }))).toBe("P0409");
    await db.exec(`update public.campuses set status = 'active' where id = '${C.north}'`);
    expect((await fam("family_leave_decide_v1", OFFICE_N, { p_id: l3.id, p_decision: "rejected", p_note: "Exam week" })).status).toBe("rejected");
    expect((await call<Any>(rpc, "family_leave_review_list_v1", { p_tenant_id: T.B, p_actor_id: U.pB, p_status: null })).items).toHaveLength(0);
  });
  it("the table is closed to direct reads except by the people the rule allows", async () => {
    const rows = await q<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.student_leave_requests'::regclass`);
    expect(rows[0]).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    const pol = await q<{ policyname: string }>(`select policyname from pg_policies where tablename = 'student_leave_requests'`);
    expect(pol.map((p) => p.policyname).sort()).toEqual(["student_leave_select_family", "student_leave_select_office"]);
    const grants = await q<{ privilege_type: string }>(`select privilege_type from information_schema.role_table_grants where table_name = 'student_leave_requests' and grantee = 'authenticated'`);
    expect(grants.map((g) => g.privilege_type)).toEqual(["SELECT"]);
  });
});

describe("the existing parent reads follow the same rule", () => {
  const stand = `create function private.fam_access_reason(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text) returns text language plpgsql stable as $$
    begin
      if p_student = '${stu(2)}'::uuid then return 'restricted_by_order'; end if;   -- a blanket custody order: every category
      if p_student = '${stu(1)}'::uuid and p_category in ('attendance', 'fees', 'transport', 'homework') then return 'category_not_granted'; end if;
      return 'allowed';
    end $$;`;
  it("without Module 4, every linked child is visible on every existing read (nothing regresses)", async () => {
    const dash = await fam("portal_parent", P1, { p_user_id: P1, p_now: new Date().toISOString() }).catch(() => null);
    const d = await call<Any>(rpc, "portal_parent", { p_tenant_id: A, p_user_id: P1, p_now: new Date().toISOString() });
    expect(dash).toBeNull();   // portal_parent takes p_user_id, not p_actor_id
    expect(d.children.map((c: Any) => c.student_id).sort()).toEqual([stu(1), stu(2)].sort());
    expect(d.children[0]).toHaveProperty("latest_attendance");
    const att = await call<Any[]>(rpc, "attendance_my_summary", { p_tenant_id: A, p_user_id: P1, p_kind: "parent", p_month: new Date().toISOString().slice(0, 7) });
    expect(att).toHaveLength(2);
    expect(await call<Any[]>(rpc, "sis_children_for_user", { p_tenant_id: A, p_user_id: P1 })).toHaveLength(2);
    expect(await call<string[]>(rpc, "family_student_ids_v1", { p_tenant_id: A, p_actor_id: P1, p_category: "fees" })).toHaveLength(2);
  });
  it("with Module 4's rule: the dashboard, attendance, fees and transport each drop what the school withholds, and nothing else", async () => {
    await installStandIn(stand);
    try {
      const d = await call<Any>(rpc, "portal_parent", { p_tenant_id: A, p_user_id: P1, p_now: new Date().toISOString() });
      expect(d.children.map((c: Any) => c.student_id)).toEqual([stu(1)]);                              // stu(2) hidden entirely
      expect(d.children[0]).not.toHaveProperty("latest_attendance");                                     // category not granted
      expect(d.children[0]).not.toHaveProperty("pending_homework");
      expect(d.children[0]).toHaveProperty("latest_report_card");                                        // other categories stay
      const month = new Date().toISOString().slice(0, 7);
      expect(await call<Any[]>(rpc, "attendance_my_summary", { p_tenant_id: A, p_user_id: P1, p_kind: "parent", p_month: month })).toHaveLength(0);
      expect(await call<Any[]>(rpc, "sis_children_for_user", { p_tenant_id: A, p_user_id: P1, p_category: "fees" })).toHaveLength(0);
      expect(await call<Any[]>(rpc, "sis_children_for_user", { p_tenant_id: A, p_user_id: P1 })).toHaveLength(1);
      expect(await call<string[]>(rpc, "family_student_ids_v1", { p_tenant_id: A, p_actor_id: P1, p_category: "transport" })).toEqual([]);
      expect((await call<Any>(rpc, "transport_parent_summary", { p_tenant_id: A, p_actor: P1 })).children).toEqual([]);
      // the student's own view never depends on a guardian rule
      expect(await call<string[]>(rpc, "family_student_ids_v1", { p_tenant_id: A, p_actor_id: S1U, p_category: "fees" })).toEqual([stu(1)]);
    } finally { await removeStandIn(); }
  });
  it("a guardian whose membership is no longer active sees nothing anywhere", async () => {
    await db.exec(`update public.tenant_memberships set status = 'suspended' where user_id = '${P2}'`);
    try {
      expect(await call<Any[]>(rpc, "sis_children_for_user", { p_tenant_id: A, p_user_id: P2 })).toHaveLength(0);
      expect(await code(fam("family_children_v1", P2))).toBe("42501");
    } finally { await db.exec(`update public.tenant_memberships set status = 'active' where user_id = '${P2}'`); }
  });
});
