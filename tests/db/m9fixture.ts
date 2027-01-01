/**
 * Shared synthetic Module 9 fixture. It talks to the database through an executor so the same seed runs on PGlite (single connection)
 * and on a real PostgreSQL server (separate connections for the concurrency tests). Synthetic data only.
 */
export interface Exec {
  q<T = Record<string, unknown>>(sql: string, p?: unknown[]): Promise<T[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  R<T = Record<string, any>>(fn: string, args: Record<string, unknown>): Promise<T>;
}

export const TA = "00000000-0000-4000-8000-0000000000a1";
export const TB = "00000000-0000-4000-8000-0000000000b1";
export const U = {
  principal: "10000000-0000-4000-8000-0000000000a1", principal2: "10000000-0000-4000-8000-0000000000a2",
  admin: "10000000-0000-4000-8000-0000000000a3", admin2: "10000000-0000-4000-8000-0000000000a4",
  t1: "10000000-0000-4000-8000-0000000000d1", t2: "10000000-0000-4000-8000-0000000000d2", t3: "10000000-0000-4000-8000-0000000000d3",
  stu0: "10000000-0000-4000-8000-0000000000e1", stu1: "10000000-0000-4000-8000-0000000000e2",
  parent0: "10000000-0000-4000-8000-0000000000c1", parentB: "10000000-0000-4000-8000-0000000000c9",
  principalB: "10000000-0000-4000-8000-0000000000b1",
};
export const USER_ROWS = (t: string) => `('${t}')`;

export interface Fx {
  session: string; cls: string; sec: string; term: string; term2: string; stu: string[]; staff: string;
  sub: { mat: string; sci: string }; sched: { mat: string; sci: string; mat2: string }; ses: { mat: string; sci: string }; bClass: string; bStudent: string;
}

const ins = async (x: Exec, sql: string, p: unknown[]) => (await x.q<{ id: string }>(sql, p))[0]!.id;
export const at = (d: number, h: number) => `2026-09-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00+05:30`;

export async function seedOrg(x: Exec, opts: { students?: number } = {}): Promise<Fx> {
  const n = opts.students ?? 8;
  await x.q(`insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")} on conflict do nothing`);
  await x.q(`insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B')`);
  await x.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'), ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TA}', '${U.admin2}', 'admin_staff', 'active'),
    ('${TA}', '${U.t1}', 'teacher', 'active'), ('${TA}', '${U.t2}', 'teacher', 'active'), ('${TA}', '${U.t3}', 'teacher', 'active'),
    ('${TA}', '${U.stu0}', 'student', 'active'), ('${TA}', '${U.stu1}', 'student', 'active'), ('${TA}', '${U.parent0}', 'parent', 'active'),
    ('${TB}', '${U.principalB}', 'principal', 'active'), ('${TB}', '${U.parentB}', 'parent', 'active')`);
  const session = await ins(x, `insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values ($1,'2026-27','2026-04-01','2027-03-31') returning id`, [TA]);
  const cls = await ins(x, `insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [TA]);
  const sec = await ins(x, `insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [TA, cls]);
  const mat = await ins(x, `insert into public.subjects (tenant_id, name, code) values ($1,'MAT','MAT') returning id`, [TA]);
  const sci = await ins(x, `insert into public.subjects (tenant_id, name, code) values ($1,'SCI','SCI') returning id`, [TA]);
  for (const s of [mat, sci]) await x.q(`insert into public.class_subjects (tenant_id, academic_session_id, class_id, subject_id, is_mandatory) values ($1,$2,$3,$4,true)`, [TA, session, cls, s]);
  const staff = await ins(x, `insert into public.staff_profiles (tenant_id, employee_code, full_name) values ($1,'T1','Teacher One') returning id`, [TA]);
  const term = await ins(x, `insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on, marks_dual_control) values ($1,$2,'Half Yearly','HY','scheduled','2026-09-14','2026-09-30', true) returning id`, [TA, session]);
  const term2 = await ins(x, `insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on, marks_dual_control) values ($1,$2,'Supplementary','SUP','scheduled','2026-11-02','2026-11-10', true) returning id`, [TA, session]);
  const sMat = await ins(x, `insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id, pass_marks) values ($1,$2,$3,$4,40) returning id`, [TA, term, cls, mat]);
  const sSci = await ins(x, `insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [TA, term, cls, sci]);
  const sMat2 = await ins(x, `insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id, pass_marks) values ($1,$2,$3,$4,40) returning id`, [TA, term2, cls, mat]);
  const sesMat = (await x.R<{ session_id: string }>("create_exam_session", { p_tenant_id: TA, p_schedule_id: sMat, p_actor_user_id: U.principal, p_starts_at: at(14, 9), p_ends_at: at(14, 12) })).session_id;
  const sesSci = (await x.R<{ session_id: string }>("create_exam_session", { p_tenant_id: TA, p_schedule_id: sSci, p_actor_user_id: U.principal, p_starts_at: at(16, 9), p_ends_at: at(16, 12) })).session_id;
  const stu: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = await ins(x, `insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,$2,$3,'8') returning id`, [TA, `A${i}`, `Student A${i}`]);
    await x.q(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values ($1,$2,$3,$4,$5,$6)`, [TA, s, session, cls, sec, i + 1]);
    stu.push(s);
  }
  await x.q(`update public.students set user_id=$1 where id=$2`, [U.stu0, stu[0]]);
  await x.q(`update public.students set user_id=$1 where id=$2`, [U.stu1, stu[1]]);
  const g = await ins(x, `insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1,$2,'Parent Zero','+919876500001') returning id`, [TA, U.parent0]);
  await x.q(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ($1,$2,$3,'mother',true)`, [TA, stu[0], g]);
  // tenant B: a class and a student, so cross-tenant references can be tried
  const bClass = await ins(x, `insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [TB]);
  const bStudent = await ins(x, `insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,'B0','Student B0','8') returning id`, [TB]);
  const gb = await ins(x, `insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1,$2,'Parent B','+919876500002') returning id`, [TB, U.parentB]);
  await x.q(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ($1,$2,$3,'father')`, [TB, bStudent, gb]);
  return { session, cls, sec, term, term2, stu, staff, sub: { mat, sci }, sched: { mat: sMat, sci: sSci, mat2: sMat2 }, ses: { mat: sesMat, sci: sesSci }, bClass, bStudent };
}

/** Registers the first `count` students, allocates them to both sittings and publishes the timetable. */
export async function registerAndPublish(x: Exec, f: Fx, count: number) {
  for (let i = 0; i < count; i++) await x.R("register_exam_candidate", { p_tenant_id: TA, p_actor_user_id: U.admin, p_term_id: f.term, p_student_id: f.stu[i] });
  for (const s of [f.ses.mat, f.ses.sci]) await x.R("allocate_exam_candidates", { p_tenant_id: TA, p_session_id: s, p_actor_user_id: U.admin, p_student_ids: f.stu.slice(0, count) });
  return x.R<{ status: string }>("publish_exam_sessions", { p_tenant_id: TA, p_term_id: f.term, p_actor_user_id: U.principal });
}

export const markRow = (student: string, section: string, theory: number | null, internal: number | null, extra: Record<string, unknown> = {}) =>
  ({ student_id: student, section_id: section, theory_marks: theory, internal_marks: internal, attendance_flag: "present", correction_note: "fixture: marks corrected", ...extra });

export const submitMarks = (x: Exec, f: Fx, sched: string, key: string, rows: unknown[], actor = U.t1) =>
  x.R<{ status: string; errors?: { code: string }[] }>("submit_exam_marks", { p_tenant_id: TA, p_schedule_id: sched, p_actor_user_id: actor, p_actor_staff_id: f.staff, p_idempotency_key: key, p_rows: JSON.stringify(rows) });
export const verifyMarks = (x: Exec, sched: string, actor: string = U.admin2) => x.R("verify_exam_marks", { p_tenant_id: TA, p_schedule_id: sched, p_actor_user_id: actor, p_decision: "verify" });
export const lockFinal = (x: Exec, f: Fx, sched: string) => x.R<{ lock_id: string }>("lock_exam_scope", { p_tenant_id: TA, p_term_id: f.term, p_schedule_id: sched, p_level: "final", p_actor_user_id: U.principal, p_reason: "Controller sign-off" });
