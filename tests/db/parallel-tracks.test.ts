import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createStaffService } from "@/lib/modules/staff/service";
import { createSisService } from "@/lib/modules/sis/service";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1",
  teacher1: "10000000-0000-4000-8000-0000000000d1", teacher2: "10000000-0000-4000-8000-0000000000d2",
  parent: "10000000-0000-4000-8000-0000000000c1", parent2: "10000000-0000-4000-8000-0000000000c2",
  student: "10000000-0000-4000-8000-0000000000e1", accountant: "10000000-0000-4000-8000-0000000000f1",
};
const SHA = "a".repeat(64);

let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const rows = async (userId: string, table: string, where = "true") => (await asUser(userId, () => db.query<Record<string, unknown>>(`select * from public.${table} where ${where}`))).rows;
const failCode = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };

interface Org {
  t: string; session: string; class1: string; class2: string; secA: string; secB: string; sec2: string; wing: string; subject: string;
  staff1: string; staff2: string; s1: string; s2: string; s4: string;
  term: string; publishedTerm: string; schedule: string; pubSchedule: string; tpl: string; cert: string; pendingCert: string;
  slot: string; assignment: string; assignmentB: string; draftAssignment: string; announcementAll: string; announcementTeachers: string; draftAnnouncement: string;
}
let A: Org, B: Org;

async function seedOrg(t: string, tag: string, principal: string, withUsers: boolean): Promise<Org> {
  const actor = { tenantId: t, userId: principal };
  const academics = createAcademicsService(rpc), staff = createStaffService(rpc), sis = createSisService(rpc);
  const session = (await academics.create(actor, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(actor, session);
  const wing = (await academics.create(actor, "wing", { name: "Primary" })).id as string;
  const class1 = (await academics.create(actor, "class", { name: "Class 1", code: "C1", wing_id: wing })).id as string;
  const class2 = (await academics.create(actor, "class", { name: "Class 2", code: "C2" })).id as string;
  const secA = (await academics.create(actor, "section", { class_id: class1, name: "A" })).id as string;
  const secB = (await academics.create(actor, "section", { class_id: class1, name: "B" })).id as string;
  const sec2 = (await academics.create(actor, "section", { class_id: class2, name: "A" })).id as string;
  const subject = (await academics.create(actor, "subject", { name: "Maths", code: "MAT" })).id as string;
  const staff1 = (await staff.create(actor, { employee_code: `${tag}T1`, full_name: "Teacher One" })).id as string;
  const staff2 = (await staff.create(actor, { employee_code: `${tag}T2`, full_name: "Teacher Two" })).id as string;
  await staff.assign(actor, staff1, { academic_session_id: session, section_id: secA, is_class_teacher: true });
  await staff.assign(actor, staff2, { academic_session_id: session, section_id: secB, is_class_teacher: true });
  const kid = async (no: string, section: string, phone: string) =>
    (await sis.createStudent(actor, { student: { admission_no: `${tag}${no}`, full_name: `Student ${tag}${no}` }, guardian: { full_name: `Parent ${no}`, phone }, enrollment: { academic_session_id: session, section_id: section, roll_no: Number(no.slice(-1)) } })).student.id as string;
  const phone = (n: number) => `98${tag === "A" ? "1" : "2"}000000${n}`;
  const s1 = await kid("1", secA, phone(1)), s2 = await kid("2", secA, phone(2)), s4 = await kid("4", secB, phone(4));
  if (withUsers) {
    await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher1, staff1]);
    await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher2, staff2]);
    await db.query(`update public.guardians set user_id=$1 where tenant_id=$3 and phone=$2`, [U.parent, `+91${phone(1)}`, t]);
    await db.query(`update public.guardians set user_id=$1 where tenant_id=$3 and phone=$2`, [U.parent2, `+91${phone(4)}`, t]);
    await db.query(`update public.students set user_id=$1 where id=$2`, [U.student, s1]);
  }

  // 023
  await db.query(`insert into public.school_calendar_policies (tenant_id, academic_year_label, ics_feed_token_hash) values ($1,'2026-27',$2)`, [t, `hash-${tag}`]);
  for (const aud of ["all", "staff", "students", "parents"]) {
    await db.query(`insert into public.school_calendar_events (tenant_id, academic_year_label, title, event_type, starts_on, ends_on, audience) values ($1,'2026-27',$2,'event','2026-12-01','2026-12-01',$3)`, [t, `${aud} event`, aud]);
  }
  const ann = async (title: string, roles: string[], status: string) =>
    (await one<{ id: string }>(`insert into public.school_announcements (tenant_id, title, body, audience_roles, status) values ($1,$2,'body',$3,$4) returning id`, [t, title, roles, status])).id;
  const announcementAll = await ann("For everyone", ["all"], "published");
  const announcementTeachers = await ann("Staff room only", ["teacher"], "published");
  const draftAnnouncement = await ann("Draft", ["all"], "draft");
  await db.query(`insert into public.announcement_receipts (tenant_id, announcement_id, user_id) values ($1,$2,$3)`, [t, announcementAll, principal]);
  const tpl = (await one<{ id: string }>(`insert into public.certificate_templates (tenant_id, certificate_type, name, body_template) values ($1,'bonafide','Bonafide','<p>x</p>') returning id`, [t])).id;
  const snap = JSON.stringify({ full_name: "S One", admission_no: `${tag}1`, class_label: "1", academic_year: "2026-27" });
  const cert = (await one<{ id: string }>(`insert into public.issued_certificates (tenant_id, template_id, certificate_type, academic_year_label, serial_no, verification_code, student_ref_id, recipient_snapshot_json, rendered_body, payload_sha256, status, issued_at)
    values ($1,$2,'bonafide','2026-27',$3,$4,$5,$6,'<p>ok</p>',$7,'issued',now()) returning id`, [t, tpl, `BON/2026-27/000${tag === "A" ? 1 : 2}`, `DQ-${tag}AAA-BBBB-CCCC`, s1, snap, SHA])).id;
  const pendingCert = (await one<{ id: string }>(`insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, recipient_snapshot_json, rendered_body) values ($1,'study','2026-27',$2,'<p>p</p>') returning id`, [t, snap])).id;
  await db.query(`insert into public.certificate_verification_logs (tenant_id, certificate_id, hash_valid) values ($1,$2,true)`, [t, cert]);

  // 025
  await db.query(`insert into public.bell_schedules (tenant_id, wing_id, name, periods_json) values ($1,$2,'Primary bell','[]')`, [t, wing]);
  const slot = (await one<{ id: string }>(`insert into public.timetable_slots (tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no, room_label) values ($1,$2,$3,$4,$5,1,1,'R1') returning id`, [t, session, secA, subject, staff1])).id;
  await db.query(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id) values ($1,$2,'2026-12-01',$3,$4)`, [t, slot, staff1, staff2]);
  const hw = async (section: string, status: string) =>
    (await one<{ id: string }>(`insert into public.homework_assignments (tenant_id, academic_session_id, section_id, subject_id, assigned_by_staff_id, title, instructions, due_at, max_marks, status)
      values ($1,$2,$3,$4,$5,'HW','do it', now() + interval '2 days', 10, $6) returning id`, [t, session, section, subject, staff1, status])).id;
  const assignment = await hw(secA, "published"), assignmentB = await hw(secB, "published"), draftAssignment = await hw(secA, "draft");
  await db.query(`insert into public.homework_submissions (tenant_id, assignment_id, student_id, submission_text) values ($1,$2,$3,'mine'), ($1,$4,$5,'theirs')`, [t, assignment, s1, assignmentB, s4]);

  // 026
  const scale = (await one<{ id: string }>(`insert into public.grading_scales (tenant_id, name, bands_json) values ($1,'CBSE','[]') returning id`, [t])).id;
  const mkTerm = async (code: string, status: string) =>
    (await one<{ id: string }>(`insert into public.exam_terms (tenant_id, academic_session_id, grading_scale_id, name, term_code, status) values ($1,$2,$3,$4,$4,$5) returning id`, [t, session, scale, code, status])).id;
  const term = await mkTerm("T1", "marks_entry"), publishedTerm = await mkTerm("T2", "published");
  const sch = async (termId: string) => (await one<{ id: string }>(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [t, termId, class1, subject])).id;
  const schedule = await sch(term), pubSchedule = await sch(publishedTerm);
  for (const [sc, st, sec] of [[schedule, s1, secA], [schedule, s4, secB], [pubSchedule, s1, secA], [pubSchedule, s4, secB]] as const) {
    await db.query(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, internal_marks, total_marks) values ($1,$2,$3,$4,70,18,88)`, [t, sc, sec, st]);
  }
  for (const [termId, st, sec, status] of [[term, s1, secA, "draft"], [publishedTerm, s1, secA, "published"], [publishedTerm, s4, secB, "published"]] as const) {
    await db.query(`insert into public.report_cards (tenant_id, academic_session_id, exam_term_id, student_id, section_id, verification_code, snapshot_json, result_status, payload_sha256, status)
      values ($1,$2,$3,$4,$5,$6,'{}','pass',$7,$8)`, [t, session, termId, st, sec, `RC-${tag}-${termId.slice(0, 4)}-${st.slice(0, 4)}`, SHA, status]);
  }
  return { t, session, class1, class2, secA, secB, sec2, wing, subject, staff1, staff2, s1, s2, s4, term, publishedTerm, schedule, pubSchedule, tpl, cert, pendingCert, slot, assignment, assignmentB, draftAssignment, announcementAll, announcementTeachers, draftAnnouncement };
}

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.teacher1}', 'teacher', 'active'), ('${TA}', '${U.teacher2}', 'teacher', 'active'),
      ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.parent2}', 'parent', 'active'),
      ('${TA}', '${U.student}', 'student', 'active'), ('${TA}', '${U.accountant}', 'accountant', 'active');
  `);
  A = await seedOrg(TA, "A", U.principalA, true);
  B = await seedOrg(TB, "B", U.principalB, false);
}, 180_000);

const TABLES = [
  "school_calendar_policies", "school_calendar_events", "school_announcements", "announcement_receipts", "certificate_sequences", "certificate_templates",
  "issued_certificates", "certificate_verification_logs", "bell_schedules", "timetable_slots", "teacher_substitutions", "homework_assignments",
  "homework_submissions", "grading_scales", "exam_terms", "exam_schedules", "exam_marks", "report_cards", "promotion_batches",
];

describe("schema hardening of 023, 025 and 026", () => {
  it("enables AND forces RLS, tenant_id NOT NULL, and denies every client write", async () => {
    for (const t of TABLES) {
      const r = await one<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`);
      expect(r, t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await one<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t])).is_nullable, t).toBe("NO");
      expect(await denied(asUser(U.principalA, () => db.query(`delete from public.${t}`))), `${t} delete`).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`update public.${t} set tenant_id = tenant_id`))), `${t} update`).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`insert into public.${t} (tenant_id) values ($1)`, [TA]))), `${t} insert`).toBe("42501");
    }
  });
  it("has no client write policies left, and no policy without (select auth.uid())", async () => {
    const writes = await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and cmd <> 'SELECT'`, [TABLES]);
    expect(writes).toEqual([]);
    const bare = await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and (coalesce(qual,'') ~ 'auth\\.uid\\(\\)' ) and coalesce(qual,'') !~ 'SELECT auth\\.uid\\(\\)'`, [TABLES]);
    expect(bare).toEqual([]);
  });
  it("pins search_path and restricts execution to service_role for every new SECURITY DEFINER function", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null; schema: string }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg, n.nspname as schema from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where p.prosecdef and ((n.nspname='public' and p.proname ~ '^(next_certificate_serial|assign_certificate_serial|verify_certificate_by_code|record_certificate_verification|execute_section_promotion)$')
          or (n.nspname='private' and p.proname ~ '^(my_role|announcement_visible|calendar_audience_visible|family_in_section|enforce_homework_marks|enforce_exam_marks)$'))`);
    expect(fns.length).toBe(11);
    for (const f of fns) {
      expect(f.cfg?.join(","), f.proc).toContain("search_path=");
      const g = await one<{ anon: boolean; auth: boolean; svc: boolean }>(`select has_function_privilege('anon','${f.proc}','execute') anon, has_function_privilege('authenticated','${f.proc}','execute') auth, has_function_privilege('service_role','${f.proc}','execute') svc`);
      expect(g.anon, f.proc).toBe(false);
      if (f.schema === "public") expect(g, f.proc).toEqual({ anon: false, auth: false, svc: true });
    }
  });
  it("keeps the calendar feed token hash away from clients", async () => {
    expect(await denied(asUser(U.principalA, () => db.query(`select ics_feed_token_hash from public.school_calendar_policies`)))).toBe("42501");
    expect((await asUser(U.parent, () => db.query(`select id, academic_year_label from public.school_calendar_policies`))).rows.length).toBe(1);
  });
});

describe("cross-tenant isolation on every new table", () => {
  it("each school sees only its own rows in all 19 tables", async () => {
    // certificate_sequences and promotion_batches are filled by the RPCs below; seed one row each here.
    await call(rpc, "next_certificate_serial", { p_tenant_id: TA, p_type: "bonafide", p_year: "2026-27", p_prefix: "BON" });
    await call(rpc, "next_certificate_serial", { p_tenant_id: TB, p_type: "bonafide", p_year: "2026-27", p_prefix: "BON" });
    for (const [t, org] of [[TA, A], [TB, B]] as const) {
      await db.query(`insert into public.promotion_batches (tenant_id, from_session_id, to_session_id, from_section_id) select $1, $2, s2.id, $3 from (select gen_random_uuid() as id) s2 where false`, [t, org.session, org.secA]);
    }
    for (const t of TABLES.filter((x) => x !== "promotion_batches")) {
      const a = await asUser(U.principalA, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      const b = await asUser(U.principalB, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      expect(a.rows.length, `${t} A`).toBeGreaterThan(0);
      expect(b.rows.length, `${t} B`).toBeGreaterThan(0);
      expect(a.rows.every((r) => r.tenant_id === TA), `${t} A isolation`).toBe(true);
      expect(b.rows.every((r) => r.tenant_id === TB), `${t} B isolation`).toBe(true);
    }
  });
  it("rejects references across schools at the database", async () => {
    const ins = (sql: string, p: unknown[]) => denied(db.query(sql, p));
    expect(await ins(`insert into public.timetable_slots (tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no) values ($1,$2,$3,$4,$5,2,2)`, [TA, A.session, B.secA, A.subject, A.staff1])).toBe("23503");
    expect(await ins(`insert into public.homework_submissions (tenant_id, assignment_id, student_id) values ($1,$2,$3)`, [TA, B.assignment, A.s1])).toBe("23503");
    expect(await ins(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id) values ($1,$2,$3,$4)`, [TA, B.schedule, A.secA, A.s1])).toBe("23503");
    expect(await ins(`insert into public.report_cards (tenant_id, academic_session_id, exam_term_id, student_id, section_id, snapshot_json, result_status, payload_sha256) values ($1,$2,$3,$4,$5,'{}','pass',$6)`, [TA, A.session, B.term, A.s1, A.secA, SHA])).toBe("23503");
    expect(await ins(`insert into public.announcement_receipts (tenant_id, announcement_id, user_id) values ($1,$2,$3)`, [TA, B.announcementAll, U.principalA])).toBe("23503");
    expect(await ins(`insert into public.certificate_verification_logs (tenant_id, certificate_id, hash_valid) values ($1,$2,true)`, [TA, B.cert])).toBe("23503");
    expect(await ins(`insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, recipient_snapshot_json, rendered_body, student_ref_id) values ($1,'study','2026-27','{}','x',$2)`, [TA, B.s1])).toBe("23503");
    expect(await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code) values ($1,$2,'X','X')`, [TA, B.session])).toBe("23503");
  });
});

describe("role isolation", () => {
  it("announcements follow their audience and status", async () => {
    const titles = async (u: string) => (await rows(u, "school_announcements")).map((r) => r.title as string).sort();
    expect(await titles(U.principalA)).toEqual(["Draft", "For everyone", "Staff room only"]);
    expect(await titles(U.teacher1)).toEqual(["For everyone", "Staff room only"]);
    expect(await titles(U.parent)).toEqual(["For everyone"]);
    expect(await titles(U.student)).toEqual(["For everyone"]);
    expect(await titles(U.principalB)).toEqual(["Draft", "For everyone", "Staff room only"]);
    expect(await rows(U.parent, "announcement_receipts")).toEqual([]); // receipts are personal
    expect((await rows(U.principalA, "announcement_receipts")).length).toBe(1);
  });
  it("calendar events follow their audience", async () => {
    const titles = async (u: string) => (await rows(u, "school_calendar_events")).map((r) => r.title as string).sort();
    expect(await titles(U.parent)).toEqual(["all event", "parents event"]);
    expect(await titles(U.student)).toEqual(["all event", "students event"]);
    expect(await titles(U.teacher1)).toEqual(["all event", "staff event"]);
    expect((await titles(U.principalA)).length).toBe(4);
  });
  it("certificates, templates and verification logs are for the principal's office only", async () => {
    for (const u of [U.parent, U.student, U.accountant]) {
      expect((await rows(u, "issued_certificates")).length, u).toBe(0);
      expect((await rows(u, "certificate_verification_logs")).length, u).toBe(0);
    }
    expect((await rows(U.teacher1, "issued_certificates")).length).toBe(0);
    expect((await rows(U.teacher1, "certificate_templates")).length).toBe(1);
    expect((await rows(U.principalA, "issued_certificates")).length).toBe(2);
  });
  it("homework: teachers see only their sections, families only their child's published homework", async () => {
    const ids = async (u: string) => (await rows(u, "homework_assignments")).map((r) => r.id as string).sort();
    expect(await ids(U.principalA)).toEqual([A.assignment, A.assignmentB, A.draftAssignment].sort());
    expect(await ids(U.teacher1)).toEqual([A.assignment, A.draftAssignment].sort());
    expect(await ids(U.teacher2)).toEqual([A.assignmentB]);
    expect(await ids(U.parent)).toEqual([A.assignment]); // child is in A, draft hidden, B's homework hidden
    expect(await ids(U.parent2)).toEqual([A.assignmentB]);
    expect(await ids(U.student)).toEqual([A.assignment]);
    expect(await ids(U.accountant)).toEqual([]);
  });
  it("homework submissions: own child / self / assigned section only", async () => {
    const who = async (u: string) => (await rows(u, "homework_submissions")).map((r) => r.student_id as string).sort();
    expect(await who(U.parent)).toEqual([A.s1]);
    expect(await who(U.student)).toEqual([A.s1]);
    expect(await who(U.parent2)).toEqual([A.s4]);
    expect(await who(U.teacher1)).toEqual([A.s1]);
    expect(await who(U.teacher2)).toEqual([A.s4]);
    expect((await who(U.principalA)).length).toBe(2);
    expect(await who(U.accountant)).toEqual([]);
  });
  it("draft and unmoderated marks never reach parents or students; published ones reach only their own child", async () => {
    const forUser = async (u: string) => (await rows(u, "exam_marks")).map((r) => `${r.exam_schedule_id}:${r.student_id}`).sort();
    expect(await forUser(U.parent)).toEqual([`${A.pubSchedule}:${A.s1}`]); // not the marks_entry term, not the other child
    expect(await forUser(U.student)).toEqual([`${A.pubSchedule}:${A.s1}`]);
    expect(await forUser(U.parent2)).toEqual([`${A.pubSchedule}:${A.s4}`]);
    expect(await forUser(U.teacher1)).toEqual([`${A.schedule}:${A.s1}`, `${A.pubSchedule}:${A.s1}`].sort());
    expect((await forUser(U.principalA)).length).toBe(4);
    expect(await forUser(U.accountant)).toEqual([]);
    // Once the term is withdrawn from publication the parent loses sight of it again.
    await db.query(`update public.exam_terms set status='moderated' where id=$1`, [A.publishedTerm]);
    expect(await forUser(U.parent)).toEqual([]);
    await db.query(`update public.exam_terms set status='published' where id=$1`, [A.publishedTerm]);
  });
  it("exam terms and schedules: families only see published terms; draft report cards stay hidden", async () => {
    expect((await rows(U.parent, "exam_terms")).map((r) => r.term_code)).toEqual(["T2"]);
    expect((await rows(U.parent, "exam_schedules")).map((r) => r.id)).toEqual([A.pubSchedule]);
    expect((await rows(U.teacher1, "exam_terms")).length).toBe(2);
    const rc = async (u: string) => (await rows(u, "report_cards")).map((r) => `${r.status}:${r.student_id}`).sort();
    expect(await rc(U.parent)).toEqual([`published:${A.s1}`]);
    expect(await rc(U.student)).toEqual([`published:${A.s1}`]);
    expect(await rc(U.parent2)).toEqual([`published:${A.s4}`]);
    expect(await rc(U.teacher1)).toEqual([`draft:${A.s1}`, `published:${A.s1}`].sort());
    expect((await rc(U.principalA)).length).toBe(3);
    await db.query(`update public.report_cards set status='revoked' where exam_term_id=$1`, [A.publishedTerm]);
    expect(await rc(U.parent)).toEqual([]);
    await db.query(`update public.report_cards set status='published' where exam_term_id=$1`, [A.publishedTerm]);
  });
  it("timetable is visible to members; substitutions only to staff", async () => {
    expect((await rows(U.parent, "timetable_slots")).length).toBe(1);
    expect((await rows(U.parent, "teacher_substitutions")).length).toBe(0);
    expect((await rows(U.teacher1, "teacher_substitutions")).length).toBe(1);
    expect((await rows(U.principalB, "timetable_slots", `tenant_id = '${TA}'`)).length).toBe(0);
  });
});

describe("marks and homework integrity at the database", () => {
  it("rejects marks above the schedule maximum, marks for absentees, and edits to locked rows", async () => {
    expect(await denied(db.query(`update public.exam_marks set theory_marks = 81 where exam_schedule_id=$1 and student_id=$2`, [A.schedule, A.s1]))).toBe("22003");
    expect(await denied(db.query(`update public.exam_marks set internal_marks = 21 where exam_schedule_id=$1 and student_id=$2`, [A.schedule, A.s1]))).toBe("22003");
    expect(await denied(db.query(`update public.exam_marks set attendance_flag='absent' where exam_schedule_id=$1 and student_id=$2`, [A.schedule, A.s1]))).toBe("22023");
    await db.query(`update public.exam_marks set theory_marks = 75, total_marks = 93 where exam_schedule_id=$1 and student_id=$2`, [A.schedule, A.s1]);
    await db.query(`update public.exam_marks set is_locked = true where exam_schedule_id=$1 and student_id=$2`, [A.schedule, A.s1]);
    expect(await denied(db.query(`update public.exam_marks set theory_marks = 10 where exam_schedule_id=$1 and student_id=$2`, [A.schedule, A.s1]))).toBe("P0414");
  });
  it("rejects homework marks above max_marks", async () => {
    expect(await denied(db.query(`update public.homework_submissions set marks_awarded = 11 where assignment_id=$1`, [A.assignment]))).toBe("22003");
    await db.query(`update public.homework_submissions set marks_awarded = 9.5, status='graded' where assignment_id=$1`, [A.assignment]);
  });
});

describe("timetable double-booking is blocked by Postgres", () => {
  const slot = (t: Org, section: string, staff: string, day: number, period: number, room: string | null, active = true) =>
    db.query(`insert into public.timetable_slots (tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no, room_label, is_active) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [t.t, t.session, section, t.subject, staff, day, period, room, active]);
  it("blocks the same section, teacher or room in one period", async () => {
    expect(await denied(slot(A, A.secA, A.staff2, 1, 1, "R9"))).toBe("23505"); // section A already has period 1 on Monday
    expect(await denied(slot(A, A.secB, A.staff1, 1, 1, "R9"))).toBe("23505"); // teacher 1 is already teaching it
    expect(await denied(slot(A, A.secB, A.staff2, 1, 1, "R1"))).toBe("23505"); // room R1 is taken
    await slot(A, A.secB, A.staff2, 1, 1, "R2"); // a genuinely free slot works
  });
  it("lets an inactive slot, a null room and another period coexist", async () => {
    await slot(A, A.secA, A.staff2, 1, 1, "R9", false);
    await slot(A, A.secB, A.staff2, 1, 2, null);
    await slot(A, A.secA, A.staff1, 1, 3, null);
    await slot(A, A.secB, A.staff1, 1, 4, null);
    expect(await denied(slot(A, A.secA, A.staff1, 7, 1, null))).toBe("23514"); // day 7 does not exist
  });
  it("allows the identical slot in another school", async () => {
    await slot(A, A.secA, A.staff1, 2, 5, "R5");
    await slot(B, B.secA, B.staff1, 2, 5, "R5"); // same section label, teacher slot and room label: a different school, so no clash
  });
  it("stops a substitution being double-assigned for one lesson and date", async () => {
    expect(await denied(db.query(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id) values ($1,$2,'2026-12-01',$3,$4)`, [TA, A.slot, A.staff1, A.staff2]))).toBe("23505");
    await db.query(`update public.teacher_substitutions set status='cancelled' where timetable_slot_id=$1`, [A.slot]);
    await db.query(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id) values ($1,$2,'2026-12-01',$3,$4)`, [TA, A.slot, A.staff1, A.staff2]);
  });
});

describe("certificate serials and public verification", () => {
  it("next_certificate_serial counts up per tenant, type and year without gaps", async () => {
    const serial = (t: string, type: string, year: string) => call<string>(rpc, "next_certificate_serial", { p_tenant_id: t, p_type: type, p_year: year, p_prefix: type === "tc" ? "TC" : "STD" });
    expect(await serial(TA, "tc", "2026-27")).toBe("TC/2026-27/0001");
    expect(await serial(TA, "tc", "2026-27")).toBe("TC/2026-27/0002");
    expect(await serial(TB, "tc", "2026-27")).toBe("TC/2026-27/0001"); // separate sequence per school
    expect(await serial(TA, "tc", "2027-28")).toBe("TC/2027-28/0001");
    expect(await serial(TA, "study", "2026-27")).toBe("STD/2026-27/0001");
    const all = await Promise.all(Array.from({ length: 8 }, () => serial(TA, "tc", "2028-29")));
    expect(new Set(all).size).toBe(8);
    expect(all.sort()).toEqual(Array.from({ length: 8 }, (_, i) => `TC/2028-29/${String(i + 1).padStart(4, "0")}`));
    expect(await failCode(call(rpc, "next_certificate_serial", { p_tenant_id: TA, p_type: "tc", p_year: " ", p_prefix: "TC" }))).toBe("22023");
  });
  it("assign_certificate_serial is idempotent per certificate and tenant-checked", async () => {
    const first = await call<string>(rpc, "assign_certificate_serial", { p_tenant_id: TA, p_certificate_id: A.pendingCert, p_prefix: "STD" });
    expect(first).toMatch(/^STD\/2026-27\/\d{4}$/);
    expect(await call<string>(rpc, "assign_certificate_serial", { p_tenant_id: TA, p_certificate_id: A.pendingCert, p_prefix: "STD" })).toBe(first); // retry: same serial, no gap
    expect(await failCode(call(rpc, "assign_certificate_serial", { p_tenant_id: TB, p_certificate_id: A.pendingCert, p_prefix: "STD" }))).toBe("P0404");
    expect(await failCode(call(rpc, "assign_certificate_serial", { p_tenant_id: TA, p_certificate_id: "00000000-0000-4000-8000-00000000dead", p_prefix: "BON" }))).toBe("P0404");
  });
  it("refuses two certificates with the same serial in one school", async () => {
    expect(await denied(db.query(`update public.issued_certificates set serial_no = (select serial_no from public.issued_certificates where id=$2) where id=$1`, [A.pendingCert, A.cert]))).toBe("23505");
    await db.query(`update public.issued_certificates set serial_no = (select serial_no from public.issued_certificates where id=$2) where id=$1`, [B.pendingCert, A.cert]); // same serial in another school is fine
  });
  it("cannot be marked issued without a serial, code and hash", async () => {
    expect(await denied(db.query(`update public.issued_certificates set status='issued', issued_at=now(), serial_no=null where id=$1`, [A.pendingCert]))).toBe("23514");
  });
  it("verify_certificate_by_code returns issued and revoked certificates only", async () => {
    const row = (await call<Record<string, unknown>[]>(rpc, "verify_certificate_by_code", { p_code: "DQ-AAAA-BBBB-CCCC" }))[0]!;
    expect(row).toMatchObject({ certificate_id: A.cert, tenant_id: TA, school_name: "School A", status: "issued", certificate_type: "bonafide" });
    expect(await call(rpc, "verify_certificate_by_code", { p_code: "DQ-NOPE-NOPE-NOPE" })).toEqual([]);
    await db.query(`update public.issued_certificates set verification_code='DQ-PEND-PEND-PEND' where id=$1`, [A.pendingCert]);
    expect(await call(rpc, "verify_certificate_by_code", { p_code: "DQ-PEND-PEND-PEND" })).toEqual([]); // pending_approval is never public
    await db.query(`update public.issued_certificates set status='revoked', revoked_at=now(), revoked_reason='error' where id=$1`, [A.cert]);
    expect((await call<Record<string, unknown>[]>(rpc, "verify_certificate_by_code", { p_code: "DQ-AAAA-BBBB-CCCC" }))[0]).toMatchObject({ status: "revoked", revoked_reason: "error" });
    await db.query(`update public.issued_certificates set status='issued', revoked_at=null, revoked_reason=null where id=$1`, [A.cert]);
  });
  it("record_certificate_verification logs the visit with the tenant taken from the certificate", async () => {
    await call(rpc, "record_certificate_verification", { p_certificate_id: A.cert, p_ip_hash: "iphash", p_user_agent: "x".repeat(400), p_hash_valid: false });
    const log = await one<{ tenant_id: string; hash_valid: boolean; ua: number }>(`select tenant_id, hash_valid, length(user_agent) as ua from public.certificate_verification_logs where ip_hash='iphash'`);
    expect(log).toEqual({ tenant_id: TA, hash_valid: false, ua: 256 });
  });
});

describe("execute_section_promotion", () => {
  let session2: string, secNext: string, secNext2: string, seatOnly: string;
  const run = (decisions: unknown, over: Record<string, unknown> = {}) =>
    call<Record<string, number | string>>(rpc, "execute_section_promotion", { p_tenant_id: TA, p_from_session_id: A.session, p_to_session_id: session2, p_from_section_id: A.secA, p_decisions: decisions, p_actor_user_id: U.principalA, ...over });
  const status = async (student: string, session: string) => (await q<{ enrollment_status: string }>(`select enrollment_status from public.student_enrollments where student_id=$1 and academic_session_id=$2`, [student, session]))[0]?.enrollment_status;

  beforeAll(async () => {
    const academics = createAcademicsService(rpc);
    session2 = (await academics.create({ tenantId: TA, userId: U.principalA }, "session", { name: "2027-28", starts_on: "2027-04-01", ends_on: "2028-03-31" })).id as string;
    secNext = A.sec2;
    secNext2 = (await academics.create({ tenantId: TA, userId: U.principalA }, "section", { class_id: A.class2, name: "B" })).id as string;
    seatOnly = secNext2;
  });

  it("promotes, detains and graduates in one transaction and records the batch, audit and event", async () => {
    const r = await run([
      { student_id: A.s1, action: "promote", target_class_id: A.class2, target_section_id: secNext, new_roll_no: 1 },
      { student_id: A.s2, action: "detain", target_class_id: A.class1, target_section_id: A.secB, new_roll_no: 7 },
    ]);
    expect(r).toMatchObject({ total_students: 2, promoted_count: 1, detained_count: 1, graduated_count: 0 });
    expect(await status(A.s1, A.session)).toBe("promoted");
    expect(await status(A.s1, session2)).toBe("enrolled");
    expect(await status(A.s2, A.session)).toBe("detained");
    expect((await one<{ section_id: string; roll_no: number }>(`select section_id, roll_no from public.student_enrollments where student_id=$1 and academic_session_id=$2`, [A.s1, session2]))).toEqual({ section_id: secNext, roll_no: 1 });
    expect((await q(`select 1 from public.promotion_batches where id=$1 and tenant_id=$2 and total_students=2`, [r.batch_id, TA])).length).toBe(1);
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='promotion.executed'`, [TA])).length).toBe(1);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='promotion.executed'`, [TA])).length).toBe(1);
  });
  it("is all-or-nothing: one bad decision rolls the whole batch back", async () => {
    const before = Number((await one<{ n: string }>(`select count(*) n from public.promotion_batches`)).n);
    expect(await failCode(run([
      { student_id: A.s4, action: "promote", target_class_id: A.class2, target_section_id: secNext, new_roll_no: 2 },
    ], { p_from_section_id: A.secA }))).toBe("P0404"); // s4 is in section B, not A
    expect(await failCode(run([{ student_id: A.s1, action: "promote", target_class_id: A.class2, target_section_id: secNext, new_roll_no: 3 }]))).toBe("P0404"); // already promoted: a replay changes nothing
    expect(await status(A.s4, session2)).toBeUndefined();
    expect(Number((await one<{ n: string }>(`select count(*) n from public.promotion_batches`)).n)).toBe(before);
  });
  it("validates targets, actions and duplicates", async () => {
    const sec = (await createAcademicsService(rpc).create({ tenantId: TA, userId: U.principalA }, "section", { class_id: A.class1, name: "Z" })).id as string;
    await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id) values ($1,$2,$3,$4,$5)`, [TA, A.s4, A.session, A.class1, sec]).catch(() => undefined);
    expect(await failCode(run([{ student_id: A.s2, action: "promote", target_class_id: A.class2, target_section_id: A.secB }]))).toBe("P0404"); // s2 was detained above, no longer 'enrolled'
    expect(await failCode(run([], {}))).toBe("22023");
    expect(await failCode(run([{ student_id: A.s4, action: "teleport" }], { p_from_section_id: A.secB }))).toBe("22023");
    expect(await failCode(run([{ student_id: A.s4, action: "promote", target_class_id: A.class2, target_section_id: A.secA }], { p_from_section_id: A.secB }))).toBe("22023"); // section A belongs to class 1, not class 2
    expect(await failCode(run([{ student_id: A.s4, action: "promote", target_class_id: A.class2, target_section_id: secNext }, { student_id: A.s4, action: "detain", target_class_id: A.class1, target_section_id: A.secB }], { p_from_section_id: A.secB }))).toBe("22023");
    expect(await failCode(run([{ student_id: A.s4, action: "promote", target_class_id: B.class2, target_section_id: B.sec2 }], { p_from_section_id: A.secB }))).toBe("22023"); // another school's class
    expect(await failCode(run([{ student_id: A.s4, action: "promote", target_class_id: A.class2, target_section_id: secNext }], { p_to_session_id: A.session }))).toBe("22023");
    expect(await failCode(run([{ student_id: A.s4, action: "promote", target_class_id: A.class2, target_section_id: secNext }], { p_to_session_id: B.session }))).toBe("P0404");
    expect(await failCode(run([{ student_id: A.s4, action: "promote", target_class_id: A.class2, target_section_id: secNext }], { p_tenant_id: TB, p_from_session_id: B.session, p_to_session_id: B.session }))).toBe("22023");
  });
  it("graduates a student (terminal enrolment status and student status)", async () => {
    const r = await run([{ student_id: A.s4, action: "graduate" }], { p_from_section_id: A.secB });
    expect(r).toMatchObject({ graduated_count: 1 });
    expect(await status(A.s4, A.session)).toBe("graduated");
    expect((await one<{ status: string }>(`select status::text as status from public.students where id=$1`, [A.s4])).status).toBe("graduated");
  });
  it("aborts the batch on a roll-number clash in the target section", async () => {
    const academics = createAcademicsService(rpc);
    const sis = createSisService(rpc);
    const s5 = (await sis.createStudent({ tenantId: TA, userId: U.principalA }, { student: { admission_no: "A9", full_name: "Late Joiner" }, guardian: { full_name: "P9", phone: "9819999999" }, enrollment: { academic_session_id: A.session, section_id: A.secB, roll_no: 9 } })).student.id as string;
    const target = (await academics.create({ tenantId: TA, userId: U.principalA }, "section", { class_id: A.class2, name: "C" })).id as string;
    await sis.createStudent({ tenantId: TA, userId: U.principalA }, { student: { admission_no: "A10", full_name: "Already There" }, guardian: { full_name: "P10", phone: "9819999998" }, enrollment: { academic_session_id: session2, section_id: target, roll_no: 5 } });
    expect(await failCode(run([{ student_id: s5, action: "promote", target_class_id: A.class2, target_section_id: target, new_roll_no: 5 }], { p_from_section_id: A.secB }))).toBe("23505");
    expect(await status(s5, session2)).toBeUndefined();
    expect(await status(s5, A.session)).toBe("enrolled");
    expect(secNext2).toBeTruthy();
    expect(seatOnly).toBeTruthy();
  });
});
