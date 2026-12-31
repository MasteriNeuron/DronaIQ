import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createStaffService } from "@/lib/modules/staff/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createAdmissionsService } from "@/lib/modules/admissions-enroll/service";
import { createAttendanceService } from "@/lib/modules/attendance/service";
import { ZodError } from "zod";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1",
  teacher1: "10000000-0000-4000-8000-0000000000d1", teacher2: "10000000-0000-4000-8000-0000000000d2",
  parent: "10000000-0000-4000-8000-0000000000c1", parent2: "10000000-0000-4000-8000-0000000000c2",
  student: "10000000-0000-4000-8000-0000000000e1", staffer: "10000000-0000-4000-8000-0000000000f1",
};
const NOW = new Date("2026-12-01T05:00:00Z"); // 10:30 IST on 2026-12-01
const TODAY = "2026-12-01";

let db: PGlite, rpc: Rpc;
let academics: ReturnType<typeof createAcademicsService>, staff: ReturnType<typeof createStaffService>, sis: ReturnType<typeof createSisService>;
let adm: ReturnType<typeof createAdmissionsService>, att: ReturnType<typeof createAttendanceService>;
const A = { tenantId: TA, userId: U.principalA };
const B = { tenantId: TB, userId: U.principalB };
const principal = { tenantId: TA, userId: U.principalA, role: "principal" as const };
const teacher1 = { tenantId: TA, userId: U.teacher1, role: "teacher" as const };
const teacher2 = { tenantId: TA, userId: U.teacher2, role: "teacher" as const };
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
const eventCount = async (type: string, t = TA) => Number((await q<{ n: string }>(`select count(*) as n from public.domain_events where tenant_id=$1 and event_type=$2`, [t, type]))[0]!.n);

let sess: string, c1: string, c2: string, secA: string, secB: string, secC: string, sec2: string;
let s1: string, s2: string, s3: string, s4: string, staffT1: string, staffT2: string, staffB: string;
const app = (name: string, phone: string, over: Record<string, unknown> = {}) => ({
  academic_session_id: sess, target_class_id: c1,
  applicant: { full_name: name, dob: "2020-03-04", gender: "female" as const },
  guardian: { full_name: `${name} Parent`, phone, relationship: "mother" as const },
  ...over,
});
const stu = async (n: string, section: string, roll: number, phone: string) =>
  (await sis.createStudent(A, { student: { admission_no: n, full_name: `Student ${n}` }, guardian: { full_name: `Parent ${n}`, phone }, enrollment: { academic_session_id: sess, section_id: section, roll_no: roll } })).student.id as string;
const mark = (ctx: typeof principal | typeof teacher1, section: string, date: string, records: [string, string][], extra: Record<string, unknown> = {}) =>
  att.mark(ctx, { academic_session_id: sess, section_id: section, attendance_date: date, records: records.map(([student_id, status]) => ({ student_id, status })), ...extra });

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  academics = createAcademicsService(rpc); staff = createStaffService(rpc); sis = createSisService(rpc);
  adm = createAdmissionsService(rpc); att = createAttendanceService(rpc, { now: () => NOW });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.teacher1}', 'teacher', 'active'), ('${TA}', '${U.teacher2}', 'teacher', 'active'),
      ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.parent2}', 'parent', 'active'), ('${TA}', '${U.student}', 'student', 'active');
  `);
  sess = (await academics.create(A, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(A, sess);
  c1 = (await academics.create(A, "class", { name: "Class 1", code: "C1" })).id as string;
  c2 = (await academics.create(A, "class", { name: "Class 2", code: "C2" })).id as string;
  secA = (await academics.create(A, "section", { class_id: c1, name: "A" })).id as string;
  secB = (await academics.create(A, "section", { class_id: c1, name: "B" })).id as string;
  secC = (await academics.create(A, "section", { class_id: c1, name: "C", capacity: 1 })).id as string;
  sec2 = (await academics.create(A, "section", { class_id: c2, name: "A" })).id as string;

  staffT1 = (await staff.create(A, { employee_code: "T1", full_name: "Teacher One" })).id as string;
  staffT2 = (await staff.create(A, { employee_code: "T2", full_name: "Teacher Two" })).id as string;
  await staff.create(A, { employee_code: "S1", full_name: "Office Clerk", staff_category: "non_teaching" });
  staffB = (await staff.create(B, { employee_code: "B1", full_name: "Other School Staff" })).id as string;
  await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher1, staffT1]);
  await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher2, staffT2]);
  await staff.assign(A, staffT1, { academic_session_id: sess, section_id: secA, is_class_teacher: true });
  await staff.assign(A, staffT2, { academic_session_id: sess, section_id: secB, is_class_teacher: true });

  s1 = await stu("S1", secA, 1, "9810000001"); s2 = await stu("S2", secA, 2, "9810000002"); s3 = await stu("S3", secA, 3, "9810000003");
  s4 = await stu("S4", secB, 1, "9810000004");
  await db.query(`update public.guardians set user_id=$1 where phone='+919810000001'`, [U.parent]);
  await db.query(`update public.guardians set user_id=$1 where phone='+919810000004'`, [U.parent2]);
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.student, s2]);
}, 120_000);

describe("schema hardening", () => {
  const tables = ["admission_applications", "attendance_sessions", "student_attendance_records", "staff_attendance_records", "biometric_device_mappings"];
  it("enables AND forces RLS, tenant_id NOT NULL, SELECT-only for clients", async () => {
    for (const t of tables) {
      const [r] = await q<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`);
      expect(r, t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await q<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t]))[0]!.is_nullable).toBe("NO");
      expect(await denied(asUser(U.principalA, () => db.query(`delete from public.${t}`))), t).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`insert into public.${t} (tenant_id) values ($1)`, [TA]))), t).toBe("42501");
    }
  });
  it("every Sprint 2 SECURITY DEFINER function pins search_path and is service_role only", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.prosecdef and p.proname ~ '^(admissions_|convert_application_to_student|attendance_|staff_attendance_|biometric_)'`);
    expect(fns.length).toBeGreaterThanOrEqual(19);
    for (const f of fns) {
      expect(f.cfg?.join(","), f.proc).toContain("search_path=");
      const [g] = await q<{ a: boolean; b: boolean; c: boolean }>(`select has_function_privilege('anon','${f.proc}','execute') a, has_function_privilege('authenticated','${f.proc}','execute') b, has_function_privilege('service_role','${f.proc}','execute') c`);
      expect(g, f.proc).toEqual({ a: false, b: false, c: true });
    }
  });
});

describe("admission applications and 1-click enrolment", () => {
  let first: string, sibling: string;

  it("creates applications with an auto number, rejects Aadhaar and unknown fields", async () => {
    const a = await adm.create(A, app("Anaya Rao", "9820000001"));
    first = a.id as string;
    expect(a.application_no).toMatch(/^APP-2026-27-0001$/);
    expect((await adm.create(A, app("Second Child", "9820000002"))).application_no).toBe("APP-2026-27-0002");
    await expect(adm.create(A, app("X", "9820000009", { applicant: { full_name: "X", dob: "2020-01-01", gender: "male", aadhaar_number: "123412341234" } }))).rejects.toBeInstanceOf(ZodError);
    await expect(adm.create(A, app("X", "12345"))).rejects.toBeInstanceOf(ZodError);
    expect(await denied(db.query(`insert into public.admission_applications (tenant_id, academic_session_id, target_class_id, application_no, applicant_json, guardian_json)
      values ($1,$2,$3,'RAW-1','{"full_name":"A","aadhaar":"123412341234"}','{"full_name":"B","phone":"+919820000099"}')`, [TA, sess, c1]))).toBe("23514");
    expect(await failCode(adm.create(A, app("Dup", "9820000003", { application_no: "APP-2026-27-0001" })))).toBe("23505");
    expect(await failCode(adm.create(B, app("Cross", "9820000004")))).toBe("P0404"); // session of another school
  });

  it("walks the screening pipeline and refuses invalid jumps", async () => {
    await expect(adm.update(A, first, { status: "enrolled" })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(adm.enroll(A, first, { section_id: secA, admission_no: "ADM-1" }))).toBe("P0409"); // still 'submitted'
    expect(await failCode(adm.update(A, first, { status: "seat_offered" }))).toBe("P0409");
    await adm.update(A, first, { status: "under_review", documents: [{ doc_type: "birth_certificate", verified: true, storage_key: "tenants/x/birth.pdf" }], application_fee_status: "paid", application_fee_amount_paise: 50000 });
    const u = await adm.update(A, first, { status: "shortlisted" });
    expect(u).toMatchObject({ status: "shortlisted", reviewed_by: U.principalA, application_fee_status: "paid" });
    expect((u.documents_checklist_json as { verified: boolean }[])[0]!.verified).toBe(true);
    await expect(adm.update(A, first, { documents: [{ doc_type: "x", storage_key: "https://evil.example/x" }] })).rejects.toBeInstanceOf(ZodError);
    expect(((await adm.list(TA, { status: "shortlisted" })).items as unknown[]).length).toBe(1);
    expect((await adm.list(TA, { q: "anaya" })).total).toBe(1);
    expect((await adm.list(TB, {})).total).toBe(0);
  });

  it("enrols atomically (student + guardian + enrolment), emits student.enrolled and is idempotent on retry", async () => {
    const r = await adm.enroll(A, first, { section_id: secA, admission_no: "ADM-100", roll_no: 10 });
    expect(r).toMatchObject({ idempotent: false, guardian_reused: false });
    expect((await q(`select 1 from public.student_enrollments where student_id=$1 and section_id=$2 and roll_no=10`, [r.student_id, secA])).length).toBe(1);
    expect((await q<{ class_label: string; section: string }>(`select class_label, section from public.students where id=$1`, [r.student_id]))[0]).toEqual({ class_label: "Class 1", section: "A" });
    expect((await q<{ status: string; enrolled_student_id: string }>(`select status, enrolled_student_id from public.admission_applications where id=$1`, [first]))[0]).toEqual({ status: "enrolled", enrolled_student_id: r.student_id });
    const before = await eventCount("student.enrolled");
    const again = await adm.enroll(A, first, { section_id: secA, admission_no: "ADM-100", roll_no: 10 });
    expect(again).toMatchObject({ idempotent: true, student_id: r.student_id });
    expect((await q(`select 1 from public.students where admission_no='ADM-100'`)).length).toBe(1);
    expect(await eventCount("student.enrolled")).toBe(before);
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='student.enrolled' and resource_id=$2`, [TA, r.student_id])).length).toBe(1);
    expect(await failCode(adm.update(A, first, { status: "withdrawn" }))).toBe("P0409"); // enrolled is final
  });

  it("reuses the guardian when a sibling applies with the same phone", async () => {
    const a2 = (await adm.create(A, app("Sibling Rao", "9820000001", { applicant: { full_name: "Sibling Rao", dob: "2018-01-01", gender: "male" } }))).id as string;
    await adm.update(A, a2, { status: "shortlisted" });
    const r = await adm.enroll(A, a2, { section_id: secA, admission_no: "ADM-101" });
    sibling = r.student_id;
    expect(r).toMatchObject({ guardian_reused: true, idempotent: false });
    expect((await q(`select 1 from public.guardians where tenant_id=$1 and phone='+919820000001'`, [TA])).length).toBe(1);
    expect((await q(`select 1 from public.student_guardians sg join public.guardians g on g.id=sg.guardian_id where g.phone='+919820000001'`)).length).toBe(2);
    expect(sibling).toBeTruthy();
  });

  it("enforces section capacity, class match, unique admission numbers, and rolls back on failure", async () => {
    const mk = async (name: string, phone: string) => { const id = (await adm.create(A, app(name, phone))).id as string; await adm.update(A, id, { status: "shortlisted" }); return id; };
    const a = await mk("Cap One", "9830000001"), b = await mk("Cap Two", "9830000002");
    await adm.enroll(A, a, { section_id: secC, admission_no: "CAP-1" }); // capacity 1
    expect(await failCode(adm.enroll(A, b, { section_id: secC, admission_no: "CAP-2" }))).toBe("P0413");
    expect((await q<{ status: string }>(`select status from public.admission_applications where id=$1`, [b]))[0]!.status).toBe("shortlisted");
    expect(await failCode(adm.enroll(A, b, { section_id: sec2, admission_no: "CAP-2" }))).toBe("22023"); // section of another class
    expect(await failCode(adm.enroll(A, b, { section_id: secB, admission_no: "ADM-100" }))).toBe("23505");
    expect((await q(`select 1 from public.guardians where phone='+919830000002'`)).length).toBe(0); // nothing leaked from the failed attempts
    expect(await failCode(adm.enroll(A, b, { section_id: secB, admission_no: "CAP-2", roll_no: 1 }))).toBe("23505"); // roll 1 taken in B
    expect(await failCode(adm.enroll(B, b, { section_id: secB, admission_no: "X" }))).toBe("P0404"); // other school
    await adm.enroll(A, b, { section_id: secB, admission_no: "CAP-2", roll_no: 20 }); // still enrollable once the problem is fixed
  });

  it("closes the linked CRM enquiry when the admission CRM add-on is on, and never blocks the admission when it is not", async () => {
    const newLead = async (phone: string) => (await q<{ id: string }>(`insert into public.admission_leads (tenant_id, parent_name, phone, child_name, class_applying) values ($1,'P',$2,'Kid','1') returning id`, [TA, phone]))[0]!.id;
    const stage = async (id: string) => (await q<{ stage: string }>(`select stage::text as stage from public.admission_leads where id=$1`, [id]))[0]!.stage;
    const enrol = async (name: string, phone: string, lead: string, no: string) => {
      const id = (await adm.create(A, app(name, phone, { enquiry_id: lead }))).id as string;
      await adm.update(A, id, { status: "shortlisted" });
      return adm.enroll(A, id, { section_id: secB, admission_no: no });
    };
    const l1 = await newLead("+919840000001");
    expect((await enrol("Lead Kid", "9840000001", l1, "LEAD-1")).idempotent).toBe(false); // no CRM entitlement: still admitted
    expect(await stage(l1)).toBe("new_enquiry");
    await db.query(`insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ($1,'admission_crm',true)`, [TA]);
    const l2 = await newLead("+919840000002");
    await enrol("Lead Kid Two", "9840000002", l2, "LEAD-2");
    expect(await stage(l2)).toBe("enrolled");
    await expect(adm.create(A, app("Bad Lead", "9840000003", { enquiry_id: "00000000-0000-4000-8000-00000000dead" }))).rejects.toBeInstanceOf(RpcError);
  });
});

describe("student attendance", () => {
  let d1Session: string;

  it("lets an assigned teacher mark a roll-call, emits one absent/late event per student, and dedupes on re-mark", async () => {
    const r = await mark(teacher1, secA, "2026-11-30", [[s1, "present"], [s2, "absent"], [s3, "late"]]);
    d1Session = r.attendance_session_id;
    expect(r).toMatchObject({ status: "submitted", records_upserted: 3, events_emitted: 2 });
    expect(await eventCount("attendance.absent_marked")).toBe(2);
    const again = await mark(teacher1, secA, "2026-11-30", [[s1, "present"], [s2, "absent"], [s3, "late"]]);
    expect(again).toMatchObject({ records_upserted: 3, events_emitted: 0 });
    expect(again.attendance_session_id).toBe(d1Session);
    expect(await eventCount("attendance.absent_marked")).toBe(2);
    expect((await q(`select 1 from public.student_attendance_records where attendance_session_id=$1`, [d1Session])).length).toBe(3);
  });

  it("keeps teachers to their assigned sections", async () => {
    expect(await failCode(mark(teacher1, secB, "2026-11-30", [[s4, "present"]]))).toBe("42501");
    expect(await failCode(mark(teacher2, secA, "2026-11-30", [[s1, "present"]]))).toBe("42501");
    await mark(teacher2, secB, "2026-11-30", [[s4, "present"]]);
  });

  it("rejects students who are not enrolled in the section, duplicates, future dates and bad shapes", async () => {
    expect(await failCode(mark(principal, secA, "2026-11-29", [[s4, "present"]]))).toBe("P0415");
    expect(await failCode(mark(principal, secA, "2026-11-29", [[s1, "present"], [s1, "absent"]]))).toBe("22023");
    await expect(mark(principal, secA, "2026-12-02", [[s1, "present"]])).rejects.toBeInstanceOf(ApiError);
    await expect(att.mark(principal, { academic_session_id: sess, section_id: secA, attendance_date: TODAY, mode: "period", records: [{ student_id: s1, status: "present" }] })).rejects.toBeInstanceOf(ZodError);
    await expect(att.mark(principal, { academic_session_id: sess, section_id: secA, attendance_date: TODAY, records: [{ student_id: s1, status: "sleeping" }] })).rejects.toBeInstanceOf(ZodError);
    expect((await q(`select 1 from public.attendance_sessions where attendance_date='2026-11-29'`)).length).toBe(0); // failed batches leave nothing behind
  });

  it("supports period-wise attendance next to the daily roll-call", async () => {
    const r = await att.mark(teacher1, { academic_session_id: sess, section_id: secA, attendance_date: "2026-11-30", mode: "period", period_no: 3, records: [{ student_id: s1, status: "present" }, { student_id: s2, status: "absent", remarks: "bunked" }] });
    expect(r.attendance_session_id).not.toBe(d1Session);
    expect((await q<{ mode: string; period_no: number }>(`select mode, period_no from public.attendance_sessions where id=$1`, [r.attendance_session_id]))[0]).toEqual({ mode: "period", period_no: 3 });
  });

  it("locks a submitted session: teachers are blocked, principals need an audited reason", async () => {
    await att.lock(teacher1, d1Session);
    expect(await failCode(mark(teacher1, secA, "2026-11-30", [[s1, "absent"]]))).toBe("P0414");
    expect(await failCode(mark(principal, secA, "2026-11-30", [[s1, "absent"]]))).toBe("22023");
    const r = await mark(principal, secA, "2026-11-30", [[s1, "excused"]], { override_reason: "Medical certificate received" });
    expect(r.status).toBe("locked");
    expect((await q<{ status: string }>(`select status from public.student_attendance_records where attendance_session_id=$1 and student_id=$2`, [d1Session, s1]))[0]!.status).toBe("excused");
    const [log] = await q<{ metadata: { reason: string }; actor_role: string }>(`select metadata, actor_role from public.dpdp_audit_logs where tenant_id=$1 and action='attendance.override'`, [TA]);
    expect(log).toMatchObject({ metadata: { reason: "Medical certificate received" }, actor_role: "principal" });
    expect(await failCode(att.lock(teacher2, d1Session))).toBe("42501");
    expect((await att.lock(principal, d1Session)).status).toBe("locked"); // idempotent
  });

  it("returns the roster before and after the roll-call", async () => {
    const before = (await att.sectionDaily(principal, secA, { date: "2026-12-01" })) as { session: unknown; items: { status: string | null }[] };
    expect(before.session).toBeNull();
    expect(before.items.map((i) => i.status)).toEqual([null, null, null, null, null, null].slice(0, before.items.length));
    expect(before.items.length).toBeGreaterThanOrEqual(3);
    const after = (await att.sectionDaily(teacher1, secA, { date: "2026-11-30" })) as { items: { status: string }[] };
    expect(after.items.find((i) => i.status === "late")).toBeTruthy();
    await expect(att.sectionDaily(teacher2, secA, { date: "2026-11-30" })).rejects.toBeInstanceOf(ApiError);
  });

  it("builds the principal's 9 AM pulse: unmarked sections and sections below 85%", async () => {
    const day = "2026-11-27";
    await mark(principal, secA, day, [[s1, "present"], [s2, "absent"], [s3, "absent"]]); // 33.3%
    const pulse = (await att.pulse(TA, { date: day })) as { overall_attendance_pct: number; marked_sections: number; total_sections: number; unmarked_sections: { label: string }[]; low_attendance_sections: { label: string; attendance_pct: number }[]; total_absent: number; total_late: number };
    expect(pulse.marked_sections).toBe(1);
    expect(pulse.unmarked_sections.map((s) => s.label)).toContain("Class 1 B");
    expect(pulse.unmarked_sections.map((s) => s.label)).not.toContain("Class 1 A");
    expect(pulse.low_attendance_sections).toEqual([expect.objectContaining({ label: "Class 1 A", attendance_pct: 33.3 })]);
    expect(pulse.overall_attendance_pct).toBe(33.3);
    expect(pulse.total_absent).toBe(2);
    await mark(principal, secB, day, [[s4, "late"]]);
    const p2 = (await att.pulse(TA, { date: day })) as { overall_attendance_pct: number; low_attendance_sections: unknown[]; total_late: number };
    expect(p2.total_late).toBe(1);
    expect(p2.low_attendance_sections).toHaveLength(1); // B is 100%
    expect(p2.overall_attendance_pct).toBe(50); // (1 + 1) / 4
    expect(((await att.pulse(TA, { date: day, low_pct: 20 })) as { low_attendance_sections: unknown[] }).low_attendance_sections).toHaveLength(0);
    expect(((await att.pulse(TB, { date: day })) as { total_sections: number }).total_sections).toBe(0);
  });

  it("flags chronic absentees below 75% or with 3+ consecutive absent days", async () => {
    const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}`;
    // s1: P A A A P (40%, run of 3). s2: all present. s3: A A A in three days only (run of 3, too few days for the % rule)
    const plan: Record<string, string[]> = { s1: ["present", "absent", "absent", "absent", "present"], s2: ["present", "present", "present", "present", "present"], s3: ["present", "present", "absent", "absent", "excused"] };
    for (let i = 0; i < 5; i++) await mark(principal, secA, day(5 + i), [[s1, plan.s1![i]!], [s2, plan.s2![i]!], [s3, plan.s3![i]!]]);
    await mark(principal, secB, day(5), [[s4, "absent"]]); await mark(principal, secB, day(6), [[s4, "absent"]]); await mark(principal, secB, day(7), [[s4, "absent"]]);
    const res = (await att.chronicAbsentees(principal, { as_of: "2026-10-31" })) as unknown as { items: { student_id: string; attendance_pct: number; max_consecutive_absent: number; reasons: string[] }[] };
    const by = Object.fromEntries(res.items.map((i) => [i.student_id, i]));
    expect(by[s1]).toMatchObject({ attendance_pct: 40, max_consecutive_absent: 3, reasons: ["below_threshold", "consecutive_absence"] });
    expect(by[s2]).toBeUndefined();
    expect(by[s3]).toBeUndefined(); // 2 absences in a row then excused: pct 50% over 4 days < min_days, run of 2
    expect(by[s4]).toMatchObject({ max_consecutive_absent: 3, reasons: ["consecutive_absence"] });
    const strict = (await att.chronicAbsentees(principal, { as_of: "2026-10-31", min_days: 4, threshold_pct: 60 })) as unknown as { items: { student_id: string }[] };
    expect(strict.items.map((i) => i.student_id)).toContain(s3);
    expect(((await att.chronicAbsentees(principal, { as_of: "2026-10-01" })) as unknown as { items: unknown[] }).items).toEqual([]);
  });

  it("gives parents and students their own monthly summary and daily log", async () => {
    const mine = (await att.mySummary({ tenantId: TA, userId: U.parent, role: "parent" }, "parent", { month: "2026-11" })).items as { student_id: string; summary: { present: number; excused: number }; days: unknown[] }[];
    expect(mine.map((m) => m.student_id)).toEqual(expect.arrayContaining([s1]));
    expect(mine.find((m) => m.student_id === s1)!.summary).toMatchObject({ excused: 1 });
    expect(mine.some((m) => m.student_id === s4)).toBe(false);
    const own = (await att.mySummary({ tenantId: TA, userId: U.student, role: "student" }, "student", { month: "2026-11" })).items as { student_id: string; days: { status: string }[] }[];
    expect(own.map((o) => o.student_id)).toEqual([s2]);
    expect(own[0]!.days.map((d) => d.status)).toContain("absent");
    expect((await att.mySummary({ tenantId: TA, userId: U.principalB, role: "parent" }, "parent", { month: "2026-11" })).items).toEqual([]);
  });
});

describe("row level security on attendance", () => {
  const sessions = async (u: string) => (await asUser(u, () => db.query<{ section_id: string }>(`select distinct section_id from public.attendance_sessions`))).rows.map((r) => r.section_id);
  const records = async (u: string) => (await asUser(u, () => db.query<{ student_id: string }>(`select distinct student_id from public.student_attendance_records`))).rows.map((r) => r.student_id).sort();

  it("principal sees the school, a teacher only the assigned sections", async () => {
    expect((await sessions(U.principalA)).sort()).toEqual([secA, secB].sort());
    expect(await sessions(U.teacher1)).toEqual([secA]);
    expect(await sessions(U.teacher2)).toEqual([secB]);
    expect(await records(U.teacher1)).toEqual([s1, s2, s3].sort());
    expect(await records(U.teacher2)).toEqual([s4]);
  });
  it("a parent sees only their linked children, a student only themselves", async () => {
    expect(await records(U.parent)).toEqual([s1]);
    expect(await records(U.parent2)).toEqual([s4]);
    expect(await records(U.student)).toEqual([s2]);
    expect(await sessions(U.parent)).toEqual([]);
  });
  it("another school sees nothing, and clients cannot write", async () => {
    expect(await records(U.principalB)).toEqual([]);
    expect(await denied(asUser(U.teacher1, () => db.query(`update public.student_attendance_records set status='present'`)))).toBe("42501");
    expect(await denied(asUser(U.teacher1, () => db.query(`select public.attendance_mark_batch($1,$2,'teacher','{}'::jsonb)`, [TA, U.teacher1])))).toBe("42501");
  });
});

describe("staff attendance", () => {
  it("marks, lists the roster, summarises the month and stays inside the school", async () => {
    await att.staffMark(principal, { attendance_date: "2026-11-30", records: [
      { staff_id: staffT1, status: "present", check_in_at: "2026-11-30T03:30:00Z", check_out_at: "2026-11-30T11:00:00Z" },
      { staff_id: staffT2, status: "on_leave", remarks: "CL" }] });
    await att.staffMark(principal, { attendance_date: "2026-11-30", records: [{ staff_id: staffT2, status: "late" }] }); // upsert
    const day = (await att.staffList(TA, { date: "2026-11-30" })) as { items: { employee_code: string; status: string | null }[] };
    expect(Object.fromEntries(day.items.map((i) => [i.employee_code, i.status]))).toEqual({ T1: "present", T2: "late", S1: null });
    const month = (await att.staffList(TA, { month: "2026-11" })) as { items: { employee_code: string; present: number; late: number }[] };
    expect(month.items.find((i) => i.employee_code === "T1")).toMatchObject({ present: 1, late: 0 });
    expect(month.items.find((i) => i.employee_code === "T2")).toMatchObject({ late: 1 });
    expect(await failCode(att.staffMark(principal, { attendance_date: "2026-11-30", records: [{ staff_id: staffB, status: "present" }] }))).toBe("P0404");
    expect(await denied(db.query(`update public.staff_attendance_records set check_out_at = check_in_at - interval '1 hour' where staff_id=$1`, [staffT1]))).toBe("23514");
    await expect(att.staffMark(principal, { attendance_date: "2026-12-05", records: [{ staff_id: staffT1, status: "present" }] })).rejects.toBeInstanceOf(ApiError);
    expect((await asUser(U.teacher1, () => db.query(`select 1 from public.staff_attendance_records`))).rows.length).toBe(1); // only their own
    expect((await asUser(U.principalB, () => db.query(`select 1 from public.staff_attendance_records`))).rows.length).toBe(0);
    expect((await att.staffList(TB, { date: "2026-11-30" }) as { items: unknown[] }).items.length).toBe(1); // school B's own staff member, unmarked
  });
});

describe("biometric ADMS mappings and reconciliation", () => {
  let dev: string;
  const punch = (pin: string, iso: string) => db.query(`insert into public.attendance_punches (tenant_id, device_id, pin, punched_at) values ($1,$2,$3,$4)`, [TA, dev, pin, iso]);

  beforeAll(async () => {
    dev = (await q<{ id: string }>(`insert into public.adms_devices (tenant_id, serial_number, name) values ($1,'ESSL12345','Main gate') returning id`, [TA]))[0]!.id;
  });

  it("manages mappings within the school", async () => {
    const m = await att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "101", entity_type: "staff", entity_id: staffT1 });
    await att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "201", entity_type: "student", entity_id: s1 });
    await att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "202", entity_type: "student", entity_id: s3 });
    await att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "203", entity_type: "student", entity_id: s2 });
    expect((await att.mapList(TA, "student")).total).toBe(3);
    expect((await att.mapList(TA, undefined)).total).toBe(4);
    expect((await att.mapList(TB, undefined)).total).toBe(0);
    expect(await failCode(att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "999", entity_type: "staff", entity_id: staffB }))).toBe("P0404");
    expect(await failCode(att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "999", entity_type: "student", entity_id: staffT1 }))).toBe("P0404");
    await att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "101", entity_type: "staff", entity_id: staffT2 }); // remap
    await att.mapUpsert(principal, { device_sn: "ESSL12345", device_user_id: "101", entity_type: "staff", entity_id: staffT1 });
    expect(await failCode(att.mapDelete({ ...principal, tenantId: TB, userId: U.principalB }, m.id as string))).toBe("P0404");
    await expect(att.mapUpsert(principal, { device_sn: "x", device_user_id: "1", entity_type: "staff", entity_id: staffT1 })).rejects.toBeInstanceOf(ZodError);
  });

  it("resolves first-in / last-out, marks late after the cutoff, and respects the IST day boundary", async () => {
    await punch("101", "2026-12-01T03:20:00Z"); await punch("101", "2026-12-01T08:00:00Z"); await punch("101", "2026-12-01T11:30:00Z"); // 08:50 .. 17:00 IST
    await punch("101", "2026-11-30T19:00:00Z"); // 00:30 IST on Dec 1: same school day as the others
    await punch("101", "2026-12-01T19:00:00Z"); // 00:30 IST on Dec 2: not today
    await punch("201", "2026-12-01T03:45:00Z"); // 09:15 IST: exactly on the cutoff = on time
    await punch("202", "2026-12-01T04:30:00Z"); // 10:00 IST: late
    const r = (await att.reconcileBiometricPunches(principal, { date: TODAY })) as Record<string, number>;
    expect(r).toMatchObject({ staff_updated: 1, students_updated: 2, skipped_manual: 0 });
    const [staffRow] = await q<{ status: string; check_in_at: Date; check_out_at: Date; source: string }>(`select status, check_in_at, check_out_at, source from public.staff_attendance_records where staff_id=$1 and attendance_date=$2`, [staffT1, TODAY]);
    expect(staffRow).toMatchObject({ status: "present", source: "biometric_adms" });
    expect(new Date(staffRow!.check_in_at).toISOString()).toBe("2026-11-30T19:00:00.000Z"); // the 00:30 IST punch is the first of the day
    expect(new Date(staffRow!.check_out_at).toISOString()).toBe("2026-12-01T11:30:00.000Z");
    const rec = async (sid: string) => (await q<{ status: string; arrival_time: string; source: string }>(`select r.status, r.arrival_time::text, r.source from public.student_attendance_records r join public.attendance_sessions s on s.id=r.attendance_session_id where r.student_id=$1 and s.attendance_date=$2`, [sid, TODAY]))[0];
    expect(await rec(s1)).toEqual({ status: "present", arrival_time: "09:15:00", source: "biometric_adms" });
    expect(await rec(s3)).toEqual({ status: "late", arrival_time: "10:00:00", source: "biometric_adms" });
    expect((await q<{ status: string }>(`select status from public.attendance_sessions where section_id=$1 and attendance_date=$2`, [secA, TODAY]))[0]!.status).toBe("draft"); // not a teacher's roll-call
    expect(((await att.pulse(TA, { date: TODAY })) as { unmarked_sections: { label: string }[] }).unmarked_sections.map((s) => s.label)).toContain("Class 1 A");
  });

  it("is idempotent, never overwrites manual marks, and skips locked sessions", async () => {
    await mark(teacher1, secA, TODAY, [[s1, "absent"]]); // manual overrides the biometric record
    await punch("203", "2026-12-01T03:50:00Z");
    const again = (await att.reconcileBiometricPunches(principal, { date: TODAY })) as Record<string, number>;
    expect(again.skipped_manual).toBe(1); // s1 is manual now
    expect(again.students_updated).toBe(2); // s3 (unchanged) and s2
    expect((await q<{ status: string; source: string }>(`select r.status, r.source from public.student_attendance_records r join public.attendance_sessions s on s.id=r.attendance_session_id where r.student_id=$1 and s.attendance_date=$2`, [s1, TODAY]))[0]).toEqual({ status: "absent", source: "manual" });
    expect((await q(`select 1 from public.student_attendance_records r join public.attendance_sessions s on s.id=r.attendance_session_id where s.attendance_date=$1 and s.section_id=$2`, [TODAY, secA])).length).toBe(3);
    const sessionId = (await q<{ id: string }>(`select id from public.attendance_sessions where section_id=$1 and attendance_date=$2`, [secA, TODAY]))[0]!.id;
    await att.lock(principal, sessionId);
    await punch("202", "2026-12-01T03:00:00Z");
    expect(((await att.reconcileBiometricPunches(principal, { date: TODAY })) as Record<string, number>).skipped_locked).toBeGreaterThan(0);
    expect((await q<{ status: string }>(`select r.status from public.student_attendance_records r where r.attendance_session_id=$1 and r.student_id=$2`, [sessionId, s3]))[0]!.status).toBe("late");
  });

  it("falls back to the legacy ADMS pin map and ignores unmapped or other-school pins", async () => {
    await db.query(`insert into public.adms_pin_map (tenant_id, pin, student_id) values ($1,'777',$2)`, [TA, s4]);
    await punch("777", "2026-12-01T03:30:00Z"); await punch("555", "2026-12-01T03:30:00Z");
    const r = (await att.reconcileBiometricPunches(principal, { date: TODAY })) as Record<string, number>;
    expect(r.students_updated).toBeGreaterThanOrEqual(1);
    expect((await q<{ status: string }>(`select r.status from public.student_attendance_records r join public.attendance_sessions s on s.id=r.attendance_session_id where r.student_id=$1 and s.attendance_date=$2`, [s4, TODAY]))[0]!.status).toBe("present");
    const other = (await att.reconcileBiometricPunches({ tenantId: TB, userId: U.principalB, role: "principal" }, { date: TODAY })) as Record<string, number>;
    expect(other).toMatchObject({ punches: 0, staff_updated: 0, students_updated: 0 });
  });
});

describe("cross-tenant isolation on all new tables", () => {
  it("each school's principal reads only their own rows; school B's data is invisible to A", async () => {
    const sB = (await academics.create(B, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
    await academics.activateSession(B, sB);
    const cB = (await academics.create(B, "class", { name: "Class 1", code: "C1" })).id as string;
    const secBB = (await academics.create(B, "section", { class_id: cB, name: "A" })).id as string;
    const stB = (await sis.createStudent(B, { student: { admission_no: "B1", full_name: "B Student" }, guardian: { full_name: "B Parent", phone: "9810000001" }, enrollment: { academic_session_id: sB, section_id: secBB } })).student.id as string;
    await att.mark({ tenantId: TB, userId: U.principalB, role: "principal" }, { academic_session_id: sB, section_id: secBB, attendance_date: "2026-11-30", records: [{ student_id: stB, status: "present" }] });
    await att.mapUpsert({ tenantId: TB, userId: U.principalB, role: "principal" }, { device_sn: "ESSL99999", device_user_id: "1", entity_type: "student", entity_id: stB });
    await att.staffMark({ tenantId: TB, userId: U.principalB, role: "principal" }, { attendance_date: "2026-11-30", records: [{ staff_id: staffB, status: "present" }] });
    const appB = (await adm.create(B, { academic_session_id: sB, target_class_id: cB, applicant: { full_name: "B Kid", dob: "2020-01-01", gender: "male" }, guardian: { full_name: "G", phone: "9810000009", relationship: "father" } })).id as string;
    expect(appB).toBeTruthy();

    for (const t of ["admission_applications", "attendance_sessions", "student_attendance_records", "staff_attendance_records", "biometric_device_mappings"]) {
      const a = await asUser(U.principalA, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      const b = await asUser(U.principalB, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      expect(a.rows.length, `${t} A`).toBeGreaterThan(0);
      expect(b.rows.length, `${t} B`).toBeGreaterThan(0);
      expect(a.rows.every((r) => r.tenant_id === TA), `${t} A isolation`).toBe(true);
      expect(b.rows.every((r) => r.tenant_id === TB), `${t} B isolation`).toBe(true);
    }
    // A's RPCs never see B's rows.
    expect((await att.pulse(TA, { date: "2026-11-30" }) as { total_sections: number }).total_sections).toBe(3);
    expect(await failCode(att.lock({ ...principal, tenantId: TB, userId: U.principalB }, (await q<{ id: string }>(`select id from public.attendance_sessions where tenant_id=$1 limit 1`, [TA]))[0]!.id))).toBe("P0404");
  });
});
