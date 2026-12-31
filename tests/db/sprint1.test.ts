import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createStaffService, hashInviteToken } from "@/lib/modules/staff/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createBulkImportService } from "@/lib/modules/bulk-import/service";
import { ZodError } from "zod";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1",
  teacher: "10000000-0000-4000-8000-0000000000d1", otherTeacher: "10000000-0000-4000-8000-0000000000d2",
  parent: "10000000-0000-4000-8000-0000000000c1", parent2: "10000000-0000-4000-8000-0000000000c2",
  student: "10000000-0000-4000-8000-0000000000e1", accountant: "10000000-0000-4000-8000-0000000000f1", stranger: "10000000-0000-4000-8000-0000000000f9",
};

let db: PGlite, rpc: Rpc;
let academics: ReturnType<typeof createAcademicsService>, staff: ReturnType<typeof createStaffService>, sis: ReturnType<typeof createSisService>, bulk: ReturnType<typeof createBulkImportService>;
const A = { tenantId: TA, userId: U.principalA };
const B = { tenantId: TB, userId: U.principalB };
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };

let sessionId: string, session2Id: string, c1: string, c2: string, secA: string, secB: string, sec2A: string;
let aarav: string, anaya: string, kabir: string, guardianId: string;
let teacherStaff: string, otherTeacherStaff: string, admin1: string;
const guardianInput = { full_name: "Rohit Sharma", phone: "9876543210", relationship: "father" as const };
const stu = (n: string, over: Record<string, unknown> = {}) => ({ admission_no: n, full_name: `Student ${n}`, ...over });

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  academics = createAcademicsService(rpc); staff = createStaffService(rpc); sis = createSisService(rpc);
  bulk = createBulkImportService({ db: rpc, academics, sis, staff });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.accountant}', 'accountant', 'active'), ('${TA}', '${U.stranger}', 'parent', 'active');
  `);
  // Structure for school A
  sessionId = (await academics.create(A, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(A, sessionId);
  c1 = (await academics.create(A, "class", { name: "Class 1", code: "C1" })).id as string;
  c2 = (await academics.create(A, "class", { name: "Class 2", code: "C2" })).id as string;
  secA = (await academics.create(A, "section", { class_id: c1, name: "A" })).id as string;
  secB = (await academics.create(A, "section", { class_id: c1, name: "B" })).id as string;
  sec2A = (await academics.create(A, "section", { class_id: c2, name: "A" })).id as string;
});

describe("schema hardening", () => {
  const tables = ["academic_sessions", "academic_wings", "classes", "sections", "subjects", "class_subjects", "staff_profiles", "teacher_assignments", "tenant_invitations", "guardians", "student_guardians", "student_enrollments", "bulk_import_jobs"];

  it("enables AND forces RLS and keeps tenant_id NOT NULL on every new table", async () => {
    for (const t of tables) {
      const [r] = await q<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.${t}'::regclass`);
      expect(r, t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      const [c] = await q<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t]);
      expect(c!.is_nullable, t).toBe("NO");
    }
  });

  it("every Sprint 1 SECURITY DEFINER function pins search_path and is callable only by service_role", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef and p.proname ~ '^(create_tenant_invitation|revoke_tenant_invitation|accept_tenant_invitation|list_tenant_invitations|academics_|staff_|sis_|bulk_import_)'`);
    expect(fns.length).toBeGreaterThanOrEqual(24);
    for (const f of fns) {
      expect(f.cfg?.join(","), f.proc).toContain("search_path=");
      const [g] = await q<{ anon: boolean; auth: boolean; svc: boolean }>(`select has_function_privilege('anon', '${f.proc}', 'execute') as anon, has_function_privilege('authenticated', '${f.proc}', 'execute') as auth, has_function_privilege('service_role', '${f.proc}', 'execute') as svc`);
      expect(g, f.proc).toEqual({ anon: false, auth: false, svc: true });
    }
  });

  it("clients cannot write any new table directly", async () => {
    for (const t of tables) expect(await denied(asUser(U.principalA, () => db.query(`delete from public.${t}`))), t).toBe("42501");
    expect(await denied(asUser(U.principalA, () => db.query(`select token_hash from public.tenant_invitations`)))).toBe("42501");
  });
});

describe("academic structure", () => {
  it("allows only one active session per school, activated atomically", async () => {
    session2Id = (await academics.create(A, "session", { name: "2027-28", starts_on: "2027-04-01", ends_on: "2028-03-31" })).id as string;
    expect(await denied(db.query(`update public.academic_sessions set is_active = true, status = 'active' where id = $1`, [session2Id]))).toBe("23505");
    await academics.activateSession(A, session2Id);
    const rows = await q<{ id: string; is_active: boolean; status: string }>(`select id, is_active, status from public.academic_sessions where tenant_id = $1 order by name`, [TA]);
    expect(rows.filter((r) => r.is_active).map((r) => r.id)).toEqual([session2Id]);
    expect(rows.find((r) => r.id === sessionId)!.status).toBe("archived");
    await academics.activateSession(A, sessionId); // switch back
    expect((await q(`select 1 from public.academic_sessions where tenant_id=$1 and is_active`, [TA])).length).toBe(1);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='academic_session.activated'`, [TA])).length).toBeGreaterThanOrEqual(3);
  });

  it("refuses duplicates and cross-tenant references", async () => {
    expect(await failCode(academics.create(A, "class", { name: "Dup", code: "C1" }))).toBe("23505");
    expect(await failCode(academics.create(A, "section", { class_id: c1, name: "A" }))).toBe("23505");
    const bClass = (await academics.create(B, "class", { name: "Class 1", code: "C1" })).id as string; // same code in another school is fine
    expect(await failCode(academics.create(A, "section", { class_id: bClass, name: "Z" }))).toBe("23503");
    expect(await failCode(academics.remove(B, "class", c1))).toBe("P0404");
  });

  it("refuses to delete the active session", async () => {
    expect(await failCode(academics.remove(A, "session", sessionId))).toBe("P0404");
  });

  it("seeds Nursery to Class 12 with sections A/B and CBSE subjects, and is idempotent", async () => {
    const first = await academics.seedDefaultIndianK12Structure(B, {});
    expect(first.classes_added).toBe(14); // C1 already existed
    expect(first.sections_added).toBe(30);
    const again = await academics.seedDefaultIndianK12Structure(B, {});
    expect(again).toMatchObject({ classes_added: 0, sections_added: 0 });
    expect((await q(`select 1 from public.classes where tenant_id=$1`, [TB])).length).toBe(15);
    expect((await q(`select 1 from public.subjects where tenant_id=$1 and code in ('ENG','HIN','MAT','SCI','SST')`, [TB])).length).toBe(5);
    expect((await q(`select 1 from public.class_subjects where tenant_id=$1`, [TB])).length).toBeGreaterThan(50);
  });
});

describe("staff, assignments and invitations", () => {
  it("creates staff, rejects duplicate employee codes and emits staff.created", async () => {
    teacherStaff = (await staff.create(A, { employee_code: "T-001", full_name: "Meera Iyer", email: "Meera@School.in", phone: "98765 11111" })).id as string;
    otherTeacherStaff = (await staff.create(A, { employee_code: "T-002", full_name: "Imran Khan" })).id as string;
    admin1 = (await staff.create(A, { employee_code: "S-001", full_name: "Office Clerk", staff_category: "non_teaching" })).id as string;
    expect(await failCode(staff.create(A, { employee_code: "T-001", full_name: "Clone" }))).toBe("23505");
    const [row] = await q<{ email: string; phone: string }>(`select email, phone from public.staff_profiles where id=$1`, [teacherStaff]);
    expect(row).toEqual({ email: "meera@school.in", phone: "+919876511111" });
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='staff.created'`, [TA])).length).toBe(3);
    expect(((await staff.list(TA, { q: "meera" })).items as unknown[]).length).toBe(1);
    expect((await staff.list(TB, {})).total).toBe(0);
  });

  it("allows one class teacher per section and only teaching staff", async () => {
    const base = { academic_session_id: sessionId, section_id: secA };
    await staff.assign(A, teacherStaff, { ...base, is_class_teacher: true });
    expect(await failCode(staff.assign(A, otherTeacherStaff, { ...base, is_class_teacher: true }))).toBe("23505");
    await staff.assign(A, otherTeacherStaff, { ...base, subject_id: null, is_class_teacher: false });
    expect(await failCode(staff.assign(A, admin1, base))).toBe("22023");
    expect(await failCode(staff.assign(B, teacherStaff, { academic_session_id: sessionId, section_id: secA }))).toBe("P0404");
  });

  it("stores only a hash, links the login atomically on accept, and is single-use", async () => {
    const inv = await staff.createInvitation(A, { email: "meera@school.in", role: "teacher", target_entity_type: "staff", target_entity_id: teacherStaff });
    expect(inv.token.startsWith("dq_inv_")).toBe(true);
    const [stored] = await q<{ token_hash: string; status: string }>(`select token_hash, status from public.tenant_invitations where id=$1`, [inv.id]);
    expect(stored!.token_hash).toBe(hashInviteToken(inv.token));
    expect(JSON.stringify(await q(`select * from public.tenant_invitations`))).not.toContain(inv.token);

    const res = await staff.acceptInvitation(U.teacher, { token: inv.token });
    expect(res).toMatchObject({ tenant_id: TA, role: "teacher", target_entity_type: "staff" });
    expect((await q<{ user_id: string }>(`select user_id from public.staff_profiles where id=$1`, [teacherStaff]))[0]!.user_id).toBe(U.teacher);
    expect((await q<{ role: string; status: string }>(`select role::text as role, status from public.tenant_memberships where tenant_id=$1 and user_id=$2`, [TA, U.teacher]))[0]).toEqual({ role: "teacher", status: "active" });
    expect(await failCode(staff.acceptInvitation(U.otherTeacher, { token: inv.token }))).toBe("P0409"); // replay
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action in ('invite.created','invite.accepted')`, [TA])).length).toBe(2);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='invite.created'`, [TA])).length).toBe(1);
  });

  it("rejects unknown, revoked, expired and clashing invitations", async () => {
    expect(await failCode(staff.acceptInvitation(U.stranger, { token: "dq_inv_" + "x".repeat(43) }))).toBe("P0404");
    const revoked = await staff.createInvitation(A, { email: "o@school.in", role: "teacher", target_entity_type: "staff", target_entity_id: otherTeacherStaff });
    await staff.revokeInvitation(A, revoked.id);
    expect(await failCode(staff.acceptInvitation(U.otherTeacher, { token: revoked.token }))).toBe("P0410");
    expect(await failCode(staff.revokeInvitation(B, revoked.id))).toBe("P0404");

    const fresh = await staff.createInvitation(A, { email: "o@school.in", role: "teacher", target_entity_type: "staff", target_entity_id: otherTeacherStaff });
    await db.query(`update public.tenant_invitations set expires_at = now() - interval '1 minute' where id=$1`, [fresh.id]);
    expect(await failCode(staff.acceptInvitation(U.otherTeacher, { token: fresh.token }))).toBe("P0411");

    // A user who is already a principal here cannot be silently re-roled by an invitation.
    const clash = await staff.createInvitation(A, { email: "x@school.in", role: "teacher", target_entity_type: "staff", target_entity_id: otherTeacherStaff });
    expect(await failCode(staff.acceptInvitation(U.principalA, { token: clash.token }))).toBe("P0409");

    // A record that is already linked to another login cannot be claimed.
    expect(await failCode(staff.acceptInvitation(U.otherTeacher, { token: (await staff.createInvitation(A, { email: "t@school.in", role: "teacher", target_entity_type: "staff", target_entity_id: teacherStaff })).token }))).toBe("P0404");

    // Link the second teacher properly so RLS tests have two teachers.
    const ok = await staff.createInvitation(A, { phone: "9876522222", role: "teacher", target_entity_type: "staff", target_entity_id: otherTeacherStaff });
    await staff.acceptInvitation(U.otherTeacher, { token: ok.token });
  });

  it("validates invitation shape", async () => {
    await expect(staff.createInvitation(A, { role: "teacher" })).rejects.toBeInstanceOf(ZodError);
    await expect(staff.createInvitation(A, { email: "a@b.in", role: "super_admin" })).rejects.toBeInstanceOf(ZodError);
    await expect(staff.createInvitation(A, { email: "a@b.in", role: "parent", target_entity_type: "staff", target_entity_id: teacherStaff })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(staff.createInvitation(A, { email: "a@b.in", role: "teacher", target_entity_type: "staff", target_entity_id: "00000000-0000-4000-8000-00000000dead" }))).toBe("P0404");
  });
});

describe("SIS and family graph", () => {

  it("admits a student atomically with a primary guardian and first enrollment", async () => {
    const r = await sis.createStudent(A, { student: stu("A001", { full_name: "Aarav Sharma", gender: "male", category: "general", pen_number: "12345678901", dob: "2019-05-04" }), guardian: guardianInput, enrollment: { academic_session_id: sessionId, section_id: secA, roll_no: 1 } });
    aarav = r.student.id as string; guardianId = r.guardian_id;
    expect(r.guardian_reused).toBe(false);
    expect(r.student).not.toHaveProperty("medical_notes");
    expect((await q<{ class_label: string; section: string; apaar_status: string }>(`select class_label, section, apaar_status from public.students where id=$1`, [aarav]))[0]).toEqual({ class_label: "Class 1", section: "A", apaar_status: "not_attempted" });
    expect((await q(`select 1 from public.student_guardians where student_id=$1 and is_primary`, [aarav])).length).toBe(1);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='student.enrolled'`, [TA])).length).toBe(1);
  });

  it("reuses an existing guardian for siblings instead of duplicating", async () => {
    const r = await sis.createStudent(A, { student: stu("A002", { full_name: "Anaya Sharma" }), guardian: { ...guardianInput, phone: "+91 98765-43210" }, enrollment: { academic_session_id: sessionId, section_id: sec2A, roll_no: 1 } });
    anaya = r.student.id as string;
    expect(r).toMatchObject({ guardian_id: guardianId, guardian_reused: true });
    expect((await q(`select 1 from public.guardians where tenant_id=$1`, [TA])).length).toBe(1);
    // Explicit link of an existing guardian to a third child.
    const k = await sis.createStudent(A, { student: stu("A003", { full_name: "Kabir Verma" }), guardian: { full_name: "Neha Verma", phone: "9811111111", relationship: "mother" }, enrollment: { academic_session_id: sessionId, section_id: secB, roll_no: 1 } });
    kabir = k.student.id as string;
    await sis.linkGuardian(A, kabir, { id: guardianId, relationship: "legal_guardian" });
    expect((await q(`select 1 from public.guardians where tenant_id=$1`, [TA])).length).toBe(2);
    expect((await q(`select 1 from public.student_guardians where guardian_id=$1`, [guardianId])).length).toBe(3);
    expect(await failCode(sis.linkGuardian(A, kabir, { id: guardianId }))).toBe("23505");
  });

  it("rolls back the whole admission when any part fails", async () => {
    const before = (await q<{ n: string }>(`select count(*) as n from public.guardians`))[0]!.n;
    expect(await failCode(sis.createStudent(A, { student: stu("A001"), guardian: { full_name: "New Parent", phone: "9000000001" } }))).toBe("23505");
    expect(await failCode(sis.createStudent(A, { student: stu("A777"), guardian: { full_name: "New Parent", phone: "9000000002" }, enrollment: { academic_session_id: sessionId, section_id: secA, roll_no: 1 } }))).toBe("23505");
    expect(await failCode(sis.createStudent(A, { student: stu("A778"), guardian: { full_name: "P", phone: "9000000003" }, enrollment: { academic_session_id: sessionId, section_id: "00000000-0000-4000-8000-00000000dead" } }))).toBe("P0404");
    expect((await q<{ n: string }>(`select count(*) as n from public.guardians`))[0]!.n).toBe(before);
    expect((await q(`select 1 from public.students where admission_no in ('A777','A778')`)).length).toBe(0);
  });

  it("keeps APAAR voluntary and never stores Aadhaar", async () => {
    await expect(sis.createStudent(A, { student: stu("A900", { apaar_id: "123456789012" }), guardian: guardianInput })).rejects.toBeInstanceOf(ZodError);
    await expect(sis.createStudent(A, { student: stu("A901", { aadhaar_number: "123412341234" }), guardian: guardianInput })).rejects.toBeInstanceOf(ZodError);
    await expect(sis.createStudent(A, { student: stu("A902", { pen_number: "123" }), guardian: guardianInput })).rejects.toBeInstanceOf(ZodError);
    expect(await denied(db.query(`update public.students set apaar_id = '123456789012' where id=$1`, [aarav]))).toBe("23514");
    expect((await q(`select 1 from information_schema.columns where table_name='students' and column_name ilike '%aadhaar%'`)).length).toBe(0);
    // Admission works with APAAR refused, and the sensitive change is audited.
    await sis.updateStudent(A, aarav, { apaar_status: "refused" });
    await sis.updateStudent(A, aarav, { apaar_status: "generated", apaar_id: "123456789012" });
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='student.sensitive_updated'`, [TA])).length).toBe(2);
    expect(await failCode(sis.updateStudent(A, aarav, { apaar_status: "not_attempted" }))).toBe("23514");
    expect(await failCode(sis.createStudent(A, { student: stu("DUP-PEN", { pen_number: "12345678901" }), guardian: guardianInput }))).toBe("23505");
  });

  it("filters and searches students", async () => {
    expect((await sis.listStudents(TA, { q: "aarav" })).total).toBe(1);
    expect((await sis.listStudents(TA, { q: "12345678901" })).total).toBe(1);
    expect((await sis.listStudents(TA, { q: "A002" })).total).toBe(1);
    expect((await sis.listStudents(TA, { class_id: c1 })).total).toBe(2);
    expect((await sis.listStudents(TA, { section_id: secA, academic_session_id: sessionId })).total).toBe(1);
    expect((await sis.listStudents(TA, { apaar_status: "generated" })).total).toBe(1);
    expect((await sis.listStudents(TA, { status: "alumni" })).total).toBe(0);
    expect((await sis.listStudents(TB, {})).total).toBe(0);
    expect((await sis.listStudents(TA, {}, { limit: 1, offset: 1 })).items.length).toBe(1);
  });

  it("moves a student to a new section (promotion) and keeps roll numbers unique", async () => {
    expect(await failCode(sis.enroll(A, anaya, { academic_session_id: sessionId, section_id: secA, roll_no: 1 }))).toBe("23505");
    await sis.enroll(A, anaya, { academic_session_id: sessionId, section_id: secA, roll_no: 2 });
    expect((await q<{ section: string }>(`select section from public.students where id=$1`, [anaya]))[0]!.section).toBe("A");
  });

  describe("row level security", () => {
    beforeAll(async () => {
      // Link logins: parent -> Sharma guardian, parent2 -> Verma guardian, student -> Kabir; teacher teaches section A of class 1.
      await db.query(`update public.guardians set user_id=$1 where full_name='Rohit Sharma'`, [U.parent]);
      await db.query(`update public.guardians set user_id=$1 where full_name='Neha Verma'`, [U.parent2]);
      await db.query(`update public.students set user_id=$1 where id=$2`, [U.student, kabir]);
      await db.query(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ($1,$2,'parent','active'), ($1,$3,'parent','active'), ($1,$4,'student','active') on conflict (tenant_id,user_id) do nothing`, [TA, U.parent, U.parent2, U.student]);
    });
    const names = async (userId: string) => (await asUser(userId, () => db.query<{ full_name: string }>(`select full_name from public.students order by full_name`))).rows.map((r) => r.full_name);

    it("office roles read their whole school and nothing of another", async () => {
      expect(await names(U.principalA)).toEqual(["Aarav Sharma", "Anaya Sharma", "Kabir Verma"]);
      expect(await names(U.accountant)).toEqual(["Aarav Sharma", "Anaya Sharma", "Kabir Verma"]);
      expect(await names(U.principalB)).toEqual([]);
    });
    it("a parent sees only their linked children (siblings included)", async () => {
      expect(await names(U.parent)).toEqual(["Aarav Sharma", "Anaya Sharma", "Kabir Verma"]); // Kabir was linked as a legal_guardian ward
      expect(await names(U.parent2)).toEqual(["Kabir Verma"]);
      expect(await names(U.stranger)).toEqual([]);
      const g = await asUser(U.parent2, () => db.query(`select 1 from public.guardians`));
      expect(g.rows.length).toBe(1);
    });
    it("a student sees only themselves", async () => {
      expect(await names(U.student)).toEqual(["Kabir Verma"]);
      expect((await asUser(U.student, () => db.query(`select 1 from public.student_guardians`))).rows.length).toBe(0);
    });
    it("a teacher sees only students in assigned sections", async () => {
      expect(await names(U.teacher)).toEqual(["Aarav Sharma", "Anaya Sharma"]);
      expect((await asUser(U.teacher, () => db.query(`select 1 from public.student_enrollments`))).rows.length).toBe(2);
      expect((await asUser(U.teacher, () => db.query(`select 1 from public.guardians`))).rows.length).toBe(0);
      expect((await asUser(U.teacher, () => db.query(`select 1 from public.tenant_invitations`))).rows.length).toBe(0);
    });
    it("staff directory is leadership-only, teachers see their own profile", async () => {
      expect((await asUser(U.principalA, () => db.query(`select 1 from public.staff_profiles`))).rows.length).toBe(3);
      expect((await asUser(U.teacher, () => db.query(`select 1 from public.staff_profiles`))).rows.length).toBe(1);
      expect((await asUser(U.parent, () => db.query(`select 1 from public.staff_profiles`))).rows.length).toBe(0);
      expect((await asUser(U.principalB, () => db.query(`select 1 from public.staff_profiles`))).rows.length).toBe(0);
    });
    it("a parent cannot read the invitation list or academic structure writes", async () => {
      expect((await asUser(U.parent, () => db.query(`select 1 from public.tenant_invitations`))).rows.length).toBe(0);
      expect(await denied(asUser(U.principalA, () => db.query(`insert into public.classes (tenant_id, name, code) values ($1,'x','X')`, [TA])))).toBe("42501");
    });
    it("a user cannot call the RPCs directly", async () => {
      expect(await denied(asUser(U.principalA, () => db.query(`select public.sis_list_students($1, '{}'::jsonb, 10, 0)`, [TA])))).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`select public.accept_tenant_invitation('x', $1)`, [U.principalA])))).toBe("42501");
    });
  });

  it("serves a parent's children and a student's own record through the services", async () => {
    const kids = await sis.myChildren(TA, U.parent);
    expect(kids.map((k) => k.full_name).sort()).toEqual(["Aarav Sharma", "Anaya Sharma", "Kabir Verma"]);
    expect(kids.every((k) => !("medical_notes" in k))).toBe(true);
    expect((await sis.myChildren(TA, U.parent2)).length).toBe(1);
    expect(await sis.myChildren(TA, U.stranger)).toEqual([]);
    expect((await sis.myStudentRecord(TA, U.student))!.full_name).toBe("Kabir Verma");
    expect(await sis.myStudentRecord(TB, U.student)).toBeNull();
  });

  it("scopes teachers in the service layer too", async () => {
    expect((await sis.listStudents(TA, {}, { limit: 50, offset: 0 }, { assignedToUser: U.teacher })).total).toBe(2);
    expect(await sis.getStudent(TA, kabir, { assignedToUser: U.teacher })).toBeNull();
    expect((await sis.getStudent(TA, aarav, { assignedToUser: U.teacher }))!.full_name).toBe("Aarav Sharma");
    expect((await sis.getStudent(TA, aarav))!.guardians).toHaveLength(1);
    expect(await sis.getStudent(TB, aarav)).toBeNull();
  });
});

describe("bulk CSV import and export", () => {
  const hdr = "admission_no,full_name,class_code,section,guardian_name,guardian_phone,dob,gender,pen_number,apaar_status,roll_no";

  it("dry-run validates without writing and records a 'validated' job", async () => {
    const csv = `${hdr}\nB001,Riya Singh,C1,A,Amit Singh,9123456780,2019-01-01,female,,not_attempted,5\nB002,Bad Row,C9,A,Amit Singh,9123456780,,,,,`;
    const r = await bulk.run(A, "students", csv, { dryRun: true });
    expect(r).toMatchObject({ total: 2, succeeded: 1, failed: 1, dry_run: true });
    expect(r.errors[0]).toMatchObject({ row: 3 });
    expect(r.job).toMatchObject({ status: "validated" });
    expect((await q(`select 1 from public.students where admission_no like 'B00%'`)).length).toBe(0);
  });

  it("imports valid rows, reports bad ones, reuses a shared guardian and rejects in-file duplicates", async () => {
    const csv = [hdr,
      "B001,Riya Singh,C1,A,Amit Singh,9123456780,2019-01-01,female,,not_attempted,5",
      "B002,Rohan Singh,C1,B,Amit Singh,+91 91234 56780,2017-02-02,male,,refused,3",
      "B002,Dup In File,C1,B,Amit Singh,9123456780,,,,,",
      "A001,Aarav Sharma,C1,A,Rohit Sharma,9876543210,,,,,",
      "B003,Bad Phone,C1,A,Someone,12345,,,,,",
      "B004,Aadhaar As PEN,C1,A,Someone,9000000008,,,123412341234,,"].join("\r\n");
    const r = await bulk.run(A, "students", csv);
    expect(r).toMatchObject({ total: 6, succeeded: 3, failed: 3, dry_run: false });
    expect(r.errors.map((e) => e.row).sort()).toEqual([4, 6, 7]);
    expect(r.job).toMatchObject({ status: "completed", total_rows: 6, succeeded_rows: 3, failed_rows: 3 });
    expect((await q(`select 1 from public.guardians where phone='+919123456780'`)).length).toBe(1);
    expect(JSON.stringify(r.errors)).not.toMatch(/duplicate key|violates|constraint/i);
    expect((await bulk.getJob(TA, r.job!.id as string))!.id).toBe(r.job!.id);
    expect(await bulk.getJob(TB, r.job!.id as string)).toBeNull();
  });

  it("imports staff and classes/sections idempotently", async () => {
    const staffCsv = "employee_code,full_name,email,phone,staff_category\nT-100,Asha Rao,asha@school.in,9811100000,teaching\nT-001,Meera Iyer,,,teaching";
    expect(await bulk.run(A, "staff", staffCsv)).toMatchObject({ succeeded: 2, failed: 0 });
    const cs = "class_code,class_name,wing,section_name,capacity\nC3,Class 3,Preparatory,A,40\nC3,Class 3,Preparatory,B,40\nC1,Class 1,,C,35";
    expect(await bulk.run(A, "classes_sections", cs)).toMatchObject({ succeeded: 3, failed: 0 });
    expect(await bulk.run(A, "classes_sections", cs)).toMatchObject({ succeeded: 3, failed: 0 });
    expect((await q(`select 1 from public.sections s join public.classes c on c.id=s.class_id where c.tenant_id=$1 and c.code='C3'`, [TA])).length).toBe(2);
    expect((await q(`select 1 from public.sections s join public.classes c on c.id=s.class_id where c.tenant_id=$1 and c.code='C1' and s.name='C'`, [TA])).length).toBe(1);
  });

  it("is idempotent: re-uploading the same CSV upserts by admission_no / employee_code and creates nothing new", async () => {
    const studentsCsv = [hdr, "B001,Riya Singh,C1,A,Amit Singh,9123456780,2019-01-01,female,,not_attempted,5", "B002,Rohan Singh,C1,B,Amit Singh,9123456780,2017-02-02,male,,refused,3"].join("\n");
    const staffCsv = "employee_code,full_name,email\nT-100,Asha Rao,asha@school.in\nT-002,Imran Khan,";
    const count = async (t: string) => Number((await q<{ n: string }>(`select count(*) as n from public.${t} where tenant_id=$1`, [TA]))[0]!.n);
    const before = { students: await count("students"), guardians: await count("guardians"), links: await count("student_guardians"), enrollments: await count("student_enrollments"), staff: await count("staff_profiles") };
    for (let i = 0; i < 2; i++) {
      expect(await bulk.run(A, "students", studentsCsv)).toMatchObject({ succeeded: 2, failed: 0 });
      expect(await bulk.run(A, "staff", staffCsv)).toMatchObject({ succeeded: 2, failed: 0 });
    }
    expect({ students: await count("students"), guardians: await count("guardians"), links: await count("student_guardians"), enrollments: await count("student_enrollments"), staff: await count("staff_profiles") }).toEqual(before);
    // An upsert changes only the cells that are filled in: blank cells never wipe data, and APAAR numbers are never touched.
    const upd = await bulk.run(A, "students", `${hdr}\nB001,Riya S. Singh,C1,A,Amit Singh,9123456780,,,,,`);
    expect(upd.succeeded).toBe(1);
    expect((await q<{ full_name: string; dob: string | null; roll_no: number }>(`select s.full_name, s.dob::text, e.roll_no from public.students s join public.student_enrollments e on e.student_id=s.id where s.admission_no='B001' and s.tenant_id=$1`, [TA]))[0]).toEqual({ full_name: "Riya S. Singh", dob: "2019-01-01", roll_no: 5 });
    expect(await bulk.run(A, "students", studentsCsv, { dryRun: true })).toMatchObject({ succeeded: 2, failed: 0, dry_run: true });
    expect((await q(`select 1 from public.students where tenant_id=$1 and admission_no='B001' and full_name='Riya S. Singh'`, [TA])).length).toBe(1); // dry run wrote nothing
  });

  it("fails clearly on bad files and marks an all-failed import as failed", async () => {
    await expect(bulk.run(A, "students", "admission_no,full_name\nX,Y")).rejects.toThrow(/missing required column/);
    await expect(bulk.run(A, "students", "")).rejects.toThrow(/empty/);
    const r = await bulk.run(A, "staff", "employee_code,full_name,staff_category\nT-900,A,wizard\nT-901,B,wizard");
    expect(r.job).toMatchObject({ status: "failed", failed_rows: 2 });
    expect(await call(rpc, "bulk_import_list", { p_tenant_id: TA, p_limit: 50, p_offset: 0 })).toMatchObject({ total: expect.any(Number) });
  });

  it("exports students and staff as CSV without medical notes or APAAR numbers, neutralising formulas", async () => {
    await sis.updateStudent(A, aarav, { medical_notes: "Asthma" });
    await db.query(`update public.students set full_name = '=HYPERLINK("http://evil")' where admission_no = 'B002'`);
    const csv = await bulk.exportStudents(TA, U.principalA, {});
    expect(csv.split("\r\n")[0]).toBe("admission_no,full_name,class,section,roll_no,dob,gender,category,rte_beneficiary,pen_number,apaar_status,status,admission_date");
    expect(csv).not.toContain("Asthma");
    expect(csv).not.toContain("123456789012");
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(await bulk.exportStudents(TB, U.principalB, {})).toBe(csv.split("\r\n")[0] + "\r\n");
    expect(await bulk.exportStaff(TA, {})).toContain("Meera Iyer");
  });
});

describe("cross-tenant isolation on all 13 new tables", () => {
  const tables = ["academic_sessions", "academic_wings", "classes", "sections", "subjects", "class_subjects", "staff_profiles", "teacher_assignments", "tenant_invitations", "guardians", "student_guardians", "student_enrollments", "bulk_import_jobs"];
  it("each school's principal reads only their own rows, and both schools have data", async () => {
    for (const t of tables) {
      const own = await asUser(U.principalA, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      const theirs = await asUser(U.principalB, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      expect(own.rows.every((r) => r.tenant_id === TA), t).toBe(true);
      expect(theirs.rows.every((r) => r.tenant_id === TB), t).toBe(true);
    }
    // Tables where school A has rows must be invisible to school B, and school B's seeded structure invisible to A.
    for (const t of ["academic_sessions", "classes", "sections", "staff_profiles", "teacher_assignments", "tenant_invitations", "guardians", "student_guardians", "student_enrollments", "bulk_import_jobs"]) {
      expect((await asUser(U.principalA, () => db.query(`select 1 from public.${t}`))).rows.length, `${t} A`).toBeGreaterThan(0);
      expect((await asUser(U.principalB, () => db.query(`select 1 from public.${t} where tenant_id = $1`, [TA]))).rows.length, `${t} B->A`).toBe(0);
    }
    for (const t of ["subjects", "class_subjects", "academic_wings"]) expect((await asUser(U.principalA, () => db.query(`select 1 from public.${t} where tenant_id = $1`, [TB]))).rows.length, `${t} A->B`).toBe(0);
    expect((await asUser(U.principalB, () => db.query(`select 1 from public.subjects`))).rows.length).toBeGreaterThan(0);
  });
});

describe("tenant isolation of every RPC", () => {
  it("never returns another school's rows", async () => {
    const other = { p_tenant_id: TB };
    expect((await call<{ total: number }>(rpc, "sis_list_students", { ...other, p_filters: {}, p_limit: 50, p_offset: 0 })).total).toBe(0);
    expect((await call<{ total: number }>(rpc, "list_tenant_invitations", { ...other, p_status: null, p_limit: 50, p_offset: 0 })).total).toBe(0);
    expect((await call<{ total: number }>(rpc, "sis_list_guardians", { ...other, p_q: null, p_limit: 50, p_offset: 0 })).total).toBe(0);
    expect(await call(rpc, "staff_get", { ...other, p_id: teacherStaff })).toBeNull();
    expect(await call(rpc, "sis_get_student", { ...other, p_student_id: "00000000-0000-4000-8000-000000000000", p_include_medical: true })).toBeNull();
  });
});
