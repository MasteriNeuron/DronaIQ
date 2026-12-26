import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { as, createDb, denied, pendingFiles } from "./harness";

/**
 * Migration 061 (supabase/pending until applied): every privilege boundary of the identity, authorization and
 * governance layer, tested against real Postgres with all earlier migrations applied.
 */
const TA = "00000000-0000-4000-8000-0000000000a1"; // school A
const TB = "00000000-0000-4000-8000-0000000000b1"; // school B
const U = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PRINCIPAL = U(1), TEACHER = U(2), ACCOUNTANT = U(3), OTHER_PRINCIPAL = U(4), STRANGER = U(5), GUARDIAN_USER = U(6), HQ = U(7), HQ2 = U(8);
const ID = (p: string, n: number) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const M = (n: number) => ID("2", n); // memberships
const SESSION = ID("3", 1), STAFF_T = ID("4", 1), STAFF_A = ID("4", 2), STAFF_P = ID("4", 3), STUDENT = ID("5", 1), GUARD = ID("6", 1), SG = ID("6", 2);
const CLASS = ID("7", 1), SECTION = ID("7", 2), SUBJECT = ID("7", 3), SLOT = ID("7", 4);

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const code = (p: Promise<unknown>) => denied(p);
const member = (user: string, sql: string) => as(db, { role: "authenticated", userId: user }, () => q<{ ok: boolean }>(sql));

beforeAll(async () => {
  db = await createDb(); // today's production schema; 061 is applied below, over existing data, as it will be in production
  await db.exec(`
    insert into auth.users (id) values ${[PRINCIPAL, TEACHER, ACCOUNTANT, OTHER_PRINCIPAL, STRANGER, GUARDIAN_USER, HQ, HQ2].map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${M(1)}', '${TA}', '${PRINCIPAL}', 'principal', 'active'),
      ('${M(2)}', '${TA}', '${TEACHER}', 'teacher', 'active'),
      ('${M(3)}', '${TA}', '${ACCOUNTANT}', 'accountant', 'active'),
      ('${M(4)}', '${TB}', '${OTHER_PRINCIPAL}', 'principal', 'active'),
      ('${M(6)}', '${TA}', '${GUARDIAN_USER}', 'parent', 'active');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on) values ('${SESSION}', '${TA}', '2026-27', '2026-04-01', '2027-03-31');
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values
      ('${STAFF_T}', '${TA}', '${TEACHER}', 'T1', 'Teacher One'), ('${STAFF_A}', '${TA}', '${ACCOUNTANT}', 'A1', 'Accountant One'), ('${STAFF_P}', '${TA}', '${PRINCIPAL}', 'P1', 'Principal One');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ('${STUDENT}', '${TA}', 'A001', 'Aarav', '5');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${GUARD}', '${TA}', '${GUARDIAN_USER}', 'Rohit', '+919876543210');
    insert into public.student_guardians (id, tenant_id, student_id, guardian_id, relationship) values ('${SG}', '${TA}', '${STUDENT}', '${GUARD}', 'father');
    insert into public.platform_admins (user_id, email, is_super) values ('${HQ}', 'owner@example.com', true), ('${HQ2}', 'support@example.com', false);
  `);
  for (const f of pendingFiles()) await db.exec(readFileSync(join(process.cwd(), "supabase", "pending", f), "utf8"));
});

describe("RLS helpers and extra roles", () => {
  it("answer exactly as before for people with one role", async () => {
    expect((await member(TEACHER, `select private.member_role_in('${TA}', array['teacher']) as ok`))[0]!.ok).toBe(true);
    expect((await member(TEACHER, `select private.member_role_in('${TA}', array['parent']) as ok`))[0]!.ok).toBe(false);
    expect((await member(TEACHER, `select private.is_tenant_member('${TB}') as ok`))[0]!.ok).toBe(false);
  });

  it("a teacher who is also a parent gets the parent role in RLS, only while it is active", async () => {
    await q(`insert into public.membership_roles (tenant_id, membership_id, user_id, base_role, granted_by) values ($1, $2, $3, 'parent', $4)`, [TA, M(2), TEACHER, PRINCIPAL]);
    expect((await member(TEACHER, `select private.member_role_in('${TA}', array['parent']) as ok`))[0]!.ok).toBe(true);
    expect((await member(TEACHER, `select private.is_tenant_member('${TA}', array['parent']::public.membership_role[]) as ok`))[0]!.ok).toBe(true);
    // never in another school
    expect((await member(TEACHER, `select private.member_role_in('${TB}', array['parent']) as ok`))[0]!.ok).toBe(false);
    // a suspended membership switches its extra roles off too
    await q(`update public.tenant_memberships set status = 'suspended' where id = $1`, [M(2)]);
    expect((await member(TEACHER, `select private.member_role_in('${TA}', array['parent']) as ok`))[0]!.ok).toBe(false);
    await q(`update public.tenant_memberships set status = 'active' where id = $1`, [M(2)]);
    // an ended role stops at once, before any sweep
    await q(`update public.membership_roles set starts_at = now() - interval '2 days', ends_at = now() - interval '1 second' where membership_id = $1`, [M(2)]);
    expect((await member(TEACHER, `select private.member_role_in('${TA}', array['parent']) as ok`))[0]!.ok).toBe(false);
  });

  it("refuses an extra role for someone else, a duplicate of the main role, self-granting and DronaIQ-only roles", async () => {
    const ins = (membership: string, user: string, role: string, by: string, des: string | null = null) =>
      q(`insert into public.membership_roles (tenant_id, membership_id, user_id, base_role, designation, granted_by) values ($1, $2, $3, $4, $5, $6)`, [TA, membership, user, role, des, by]);
    expect(await code(ins(M(2), ACCOUNTANT, "parent", PRINCIPAL))).toBe("42501");
    expect(await code(ins(M(3), ACCOUNTANT, "accountant", PRINCIPAL))).toBe("P0409");
    expect(await code(ins(M(3), ACCOUNTANT, "teacher", ACCOUNTANT))).toBe("23514");
    expect(await code(ins(M(3), ACCOUNTANT, "super_admin", PRINCIPAL))).toBe("23514");
    expect(await code(ins(M(3), ACCOUNTANT, "teacher", PRINCIPAL, "Bad Key"))).toBe("23514");
    // a school-B membership can never be attached to school A
    expect(await code(q(`insert into public.membership_roles (tenant_id, membership_id, user_id, base_role, granted_by) values ($1, $2, $3, 'teacher', $4)`, [TA, M(4), OTHER_PRINCIPAL, PRINCIPAL]))).toBe("P0404");
  });
});

describe("temporary access", () => {
  const grant = (over: Record<string, unknown> = {}) => {
    const g = { tenant: TA, membership: M(3), user: ACCOUNTANT, permission: "exams:marks_read", by: PRINCIPAL, expires: "now() + interval '7 days'", ...over };
    return q<{ id: string }>(`insert into public.access_grants (tenant_id, membership_id, user_id, permission, reason, granted_by, expires_at)
      values ($1, $2, $3, $4, 'Covering exam duty', $5, ${g.expires}) returning id`, [g.tenant, g.membership, g.user, g.permission, g.by]);
  };

  it("needs an expiry within 90 days, a real permission, and never the grantee's own hand", async () => {
    expect(await code(grant({ expires: "now() + interval '91 days'" }))).toBe("23514");
    expect(await code(grant({ by: ACCOUNTANT }))).toBe("23514");
    expect(await code(grant({ permission: "drop table" }))).toBe("23514");
    expect(await code(grant({ user: TEACHER }))).toBe("42501"); // someone else's membership
    expect(await code(grant({ tenant: TB }))).toMatch(/23503|42501/); // cross-school
  });

  it("is honoured only while active, then expires and can be revoked once", async () => {
    const [g] = await grant();
    const has = async () => (await member(ACCOUNTANT, `select private.has_access_grant('${TA}', 'exams:marks_read') as ok`))[0]!.ok;
    expect(await has()).toBe(true);
    expect((await member(ACCOUNTANT, `select private.has_access_grant('${TB}', 'exams:marks_read') as ok`))[0]!.ok).toBe(false);
    expect((await member(TEACHER, `select private.has_access_grant('${TA}', 'exams:marks_read') as ok`))[0]!.ok).toBe(false);
    expect(await code(q(`update public.access_grants set expires_at = now() + interval '30 days' where id = $1`, [g!.id]))).toBe("42501");
    await q(`update public.access_grants set revoked_at = now(), revoked_by = $2, revoke_reason = 'done' where id = $1`, [g!.id, PRINCIPAL]);
    expect(await has()).toBe(false);
    expect(await code(q(`update public.access_grants set revoked_at = now() + interval '1 minute' where id = $1`, [g!.id]))).toBe("P0409");
    const [old] = await q<{ id: string }>(`insert into public.access_grants (tenant_id, membership_id, user_id, permission, reason, granted_by, starts_at, expires_at)
      values ($1, $2, $3, 'exams:read', 'Old access', $4, now() - interval '3 days', now() - interval '1 day') returning id`, [TA, M(3), ACCOUNTANT, PRINCIPAL]);
    expect((await member(ACCOUNTANT, `select private.has_access_grant('${TA}', 'exams:read') as ok`))[0]!.ok).toBe(false);
    const swept = (await q<{ r: { grants_expired: number } }>(`select public.authz_expire_sweep() as r`))[0]!.r;
    expect(swept.grants_expired).toBeGreaterThanOrEqual(1);
    expect((await q<{ x: string | null }>(`select expiry_logged_at as x from public.access_grants where id = $1`, [old!.id]))[0]!.x).not.toBeNull();
  });
});

describe("approvals: separation of duties", () => {
  let seq = 0; // each fixture request is distinct: an identical pending request is refused (migration 062)
  const open = async (requester: string, subjectUser: string | null = null, kind = "leave") =>
    (await q<{ id: string }>(`insert into public.approval_requests (tenant_id, kind, subject_type, subject_user_id, title, requested_by, payload)
      values ($1, $2, 'staff_leave_request', $3, 'Leave for two days', $4, jsonb_build_object('fixture', $5::int)) returning id`, [TA, kind, subjectUser, requester, ++seq]))[0]!.id;
  const decide = (id: string, actor: string, tenant = TA) => q(`select public.approval_decide($1, $2, $3, 'approved', 'ok')`, [tenant, id, actor]);

  it("the requester, the person it is about, a stranger and another school can never decide", async () => {
    const id = await open(TEACHER, TEACHER);
    expect(await code(decide(id, TEACHER))).toBe("42501");
    expect(await code(decide(id, STRANGER))).toBe("42501");
    expect(await code(decide(id, OTHER_PRINCIPAL))).toBe("42501");
    expect(await code(decide(id, OTHER_PRINCIPAL, TB))).toBe("P0404");
    const forPrincipal = await open(ACCOUNTANT, PRINCIPAL);
    expect(await code(decide(forPrincipal, PRINCIPAL))).toBe("42501");
  });

  it("someone else decides once; the decision and the request cannot be rewritten", async () => {
    const id = await open(TEACHER, TEACHER);
    await decide(id, PRINCIPAL);
    expect(await code(decide(id, ACCOUNTANT))).toBe("P0409");
    expect(await code(q(`update public.approval_requests set status = 'rejected' where id = $1`, [id]))).toBe("P0409");
    const id2 = await open(TEACHER, TEACHER, "substitution");
    expect(await code(q(`update public.approval_requests set payload = '{"x":1}' where id = $1`, [id2]))).toBe("42501");
    // the schema itself refuses a self-decision even if a future code path bypasses the function
    expect(await code(q(`update public.approval_requests set status = 'approved', decided_by = requested_by, decided_at = now() where id = $1`, [id2]))).toBe("23514");
  });

  it("an expired request cannot be approved", async () => {
    const id = await open(TEACHER, TEACHER, "promotion");
    await q(`update public.approval_requests set expires_at = now() - interval '1 second' where id = $1`, [id]);
    expect(await code(decide(id, PRINCIPAL))).toBe("P0409");
    expect((await q<{ status: string }>(`select status from public.approval_requests where id = $1`, [id]))[0]!.status).toBe("pending");
    await q(`select public.authz_expire_sweep()`);
    expect((await q<{ status: string }>(`select status from public.approval_requests where id = $1`, [id]))[0]!.status).toBe("expired");
    expect(await code(decide(id, PRINCIPAL))).toBe("P0409");
  });
});

describe("separation of duties on existing workflows", () => {
  it("nobody decides their own leave; someone else can", async () => {
    const [r] = await q<{ id: string }>(`insert into public.staff_leave_requests (tenant_id, academic_session_id, staff_id, leave_type, starts_on, ends_on, total_days, reason)
      values ($1, $2, $3, 'cl', '2026-12-21', '2026-12-21', 1, 'Family') returning id`, [TA, SESSION, STAFF_P]);
    expect(await code(q(`update public.staff_leave_requests set status = 'approved', reviewed_by = $2 where id = $1`, [r!.id, PRINCIPAL]))).toBe("42501");
    expect(await code(q(`update public.staff_leave_requests set status = 'approved' where id = $1`, [r!.id]))).toBe("42501");
    await q(`update public.staff_leave_requests set status = 'rejected', reviewed_by = $2 where id = $1`, [r!.id, ACCOUNTANT]);
  });

  it("whoever prepared a payroll cannot approve it", async () => {
    const [r] = await q<{ id: string }>(`insert into public.payroll_runs (tenant_id, academic_session_id, pay_year, pay_month, status, prepared_by) values ($1, $2, 2026, 12, 'pending_approval', $3) returning id`, [TA, SESSION, ACCOUNTANT]);
    expect(await code(q(`update public.payroll_runs set status = 'approved', approved_by = $2 where id = $1`, [r!.id, ACCOUNTANT]))).toBe("42501");
    await q(`update public.payroll_runs set status = 'approved', approved_by = $2 where id = $1`, [r!.id, PRINCIPAL]);
  });

  it("a teacher cannot assign themselves as a substitute", async () => {
    await db.exec(`
      insert into public.classes (id, tenant_id, name, code) values ('${CLASS}', '${TA}', 'Class 5', 'C5');
      insert into public.sections (id, tenant_id, class_id, name) values ('${SECTION}', '${TA}', '${CLASS}', 'A');`);
    await db.exec(`insert into public.subjects (id, tenant_id, name, code) values ('${SUBJECT}', '${TA}', 'Maths', 'MATH')`);
    const slot = await q(`insert into public.timetable_slots (id, tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no)
      values ($1, $2, $3, $4, $5, $6, 1, 1) returning id`, [SLOT, TA, SESSION, SECTION, SUBJECT, STAFF_A]).catch(() => null);
    expect(slot).not.toBeNull();
    expect(await code(q(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id, assigned_by)
      values ($1, $2, '2026-12-21', $3, $4, $5)`, [TA, SLOT, STAFF_A, STAFF_T, TEACHER]))).toBe("42501");
    await q(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id, assigned_by)
      values ($1, $2, '2026-12-21', $3, $4, $5)`, [TA, SLOT, STAFF_A, STAFF_T, PRINCIPAL]);
  });

  it("a guardian cannot verify their own link to a student", async () => {
    const [v] = await q<{ id: string }>(`insert into public.guardian_verifications (tenant_id, student_guardian_id, method, evidence_note, requested_by) values ($1, $2, 'document', 'Aadhaar seen', $3) returning id`, [TA, SG, ACCOUNTANT]);
    expect(await code(q(`update public.guardian_verifications set status = 'verified', decided_by = $2, decided_at = now() where id = $1`, [v!.id, GUARDIAN_USER]))).toBe("42501");
    expect(await code(q(`update public.guardian_verifications set status = 'verified', decided_by = $2, decided_at = now() where id = $1`, [v!.id, ACCOUNTANT]))).toBe("23514");
    await q(`update public.guardian_verifications set status = 'verified', decided_by = $2, decided_at = now() where id = $1`, [v!.id, PRINCIPAL]);
    // a link from another school cannot be verified here
    expect(await code(q(`insert into public.guardian_verifications (tenant_id, student_guardian_id, method, evidence_note, requested_by) values ($1, $2, 'document', 'x-school', $3)`, [TB, SG, OTHER_PRINCIPAL]))).toBe("42501");
  });

  it("a transfer cannot be decided by whoever requested it", async () => {
    const [t] = await q<{ id: string }>(`insert into public.student_transfers (tenant_id, student_id, kind, destination_school, reason, effective_on, requested_by)
      values ($1, $2, 'outgoing', 'Another School', 'Family moving', '2027-01-01', $3) returning id`, [TA, STUDENT, ACCOUNTANT]);
    expect(await code(q(`update public.student_transfers set status = 'approved', decided_by = $2, decided_at = now() where id = $1`, [t!.id, ACCOUNTANT]))).toBe("23514");
    expect(await code(q(`insert into public.student_transfers (tenant_id, student_id, kind, reason, effective_on, requested_by) values ($1, $2, 'section_change', 'no target', '2027-01-01', $3)`, [TA, STUDENT, ACCOUNTANT]))).toBe("23514");
    expect(await code(q(`insert into public.student_transfers (tenant_id, student_id, kind, destination_school, reason, effective_on, requested_by) values ($1, $2, 'outgoing', 'X', 'other school student', '2027-01-01', $3)`, [TB, STUDENT, OTHER_PRINCIPAL]))).toBe("23503");
  });
});

describe("approvals apply their effect in the same transaction", () => {
  const req = async (kind: string, payload: Record<string, unknown>, requester: string, subjectUser: string | null = null) =>
    (await q<{ id: string }>(`insert into public.approval_requests (tenant_id, kind, subject_type, subject_user_id, title, payload, requested_by) values ($1, $2, $2, $3, 'Request', $4, $5) returning id`,
      [TA, kind, subjectUser, JSON.stringify(payload), requester]))[0]!.id;

  it("approving temporary access creates the grant; it expires on its own", async () => {
    const id = await req("access_grant", { membership_id: M(2), user_id: TEACHER, permission: "exams:publish", days: 3, reason: "Results week" }, ACCOUNTANT, TEACHER);
    await q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, id, PRINCIPAL]);
    const g = await q<{ granted_by: string; days: number }>(`select granted_by, round(extract(epoch from expires_at - starts_at) / 86400) as days from public.access_grants where approval_request_id = $1`, [id]);
    expect(g).toHaveLength(1);
    expect(g[0]!.granted_by).toBe(PRINCIPAL);
    expect(Number(g[0]!.days)).toBe(3);
  });

  it("a grant aimed at another person's membership rolls the whole decision back", async () => {
    const id = await req("access_grant", { membership_id: M(3), user_id: TEACHER, permission: "exams:publish", days: 3 }, ACCOUNTANT, TEACHER);
    expect(await code(q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, id, PRINCIPAL]))).toBe("42501");
    expect((await q<{ status: string }>(`select status from public.approval_requests where id = $1`, [id]))[0]!.status).toBe("pending");
  });

  it("a guardian verification is decided with its request, and a guardian deciding it undoes both", async () => {
    const id = await req("guardian_verification", {}, ACCOUNTANT);
    await q(`insert into public.guardian_verifications (tenant_id, student_guardian_id, method, evidence_note, requested_by, approval_request_id) values ($1, $2, 'in_person', 'Met at office', $3, $4)`, [TA, SG, ACCOUNTANT, id]);
    // the guardian is a member of the school (parent): the database still refuses
    expect(await code(q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, id, GUARDIAN_USER]))).toBe("42501");
    expect((await q<{ status: string }>(`select status from public.approval_requests where id = $1`, [id]))[0]!.status).toBe("pending");
    await q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, id, PRINCIPAL]);
    expect((await q<{ status: string }>(`select status from public.guardian_verifications where approval_request_id = $1`, [id]))[0]!.status).toBe("verified");
  });

  it("an approved substitution is assigned by the approver; the substitute cannot approve it", async () => {
    const payload = { timetable_slot_id: SLOT, substitution_date: "2026-12-22", absent_staff_id: STAFF_A, substitute_staff_id: STAFF_T, reason: "Sick" };
    const id = await req("substitution", payload, ACCOUNTANT);
    expect(await code(q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, id, TEACHER]))).toBe("42501");
    await q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, id, PRINCIPAL]);
    expect((await q<{ n: number }>(`select count(*)::int as n from public.teacher_substitutions where substitution_date = '2026-12-22' and assigned_by = $1`, [PRINCIPAL]))[0]!.n).toBe(1);
  });

  it("a transfer request is approved together with the transfer", async () => {
    const id = await req("student_transfer", {}, ACCOUNTANT);
    await q(`update public.student_transfers set status = 'cancelled' where tenant_id = $1 and student_id = $2 and status in ('requested', 'approved')`, [TA, STUDENT]);
    await q(`insert into public.student_transfers (tenant_id, student_id, kind, destination_school, reason, effective_on, requested_by, approval_request_id) values ($1, $2, 'outgoing', 'New School', 'Moving', '2027-01-01', $3, $4)`, [TA, STUDENT, ACCOUNTANT, id]);
    await q(`select public.approval_decide($1, $2, $3, 'rejected', 'Fees pending')`, [TA, id, PRINCIPAL]);
    expect((await q<{ status: string; decided_by: string }>(`select status, decided_by from public.student_transfers where approval_request_id = $1`, [id]))[0]).toEqual({ status: "rejected", decided_by: PRINCIPAL });
  });
});

describe("DronaIQ HQ roles and support sessions", () => {
  it("the existing super admin becomes the owner; everyone else starts as a platform admin", async () => {
    const r = await q<{ user_id: string; role: string }>(`select user_id, role from public.platform_admins order by email`);
    expect(r.find((x) => x.user_id === HQ)!.role).toBe("owner");
    expect(r.find((x) => x.user_id === HQ2)!.role).toBe("platform_admin");
    expect(await code(q(`update public.platform_admins set role = 'god' where user_id = $1`, [HQ2]))).toBe("23514");
  });

  it("support sessions are time-boxed, need a reason, and writing needs a second HQ person", async () => {
    const ins = (mode: string, hours: number, approver: string | null, reason = "Fix the timetable import") =>
      q(`insert into public.platform_support_sessions (tenant_id, admin_user_id, mode, reason, approved_by, expires_at) values ($1, $2, $3, $4, $5, now() + ($6 || ' hours')::interval)`, [TA, HQ2, mode, reason, approver, String(hours)]);
    expect(await code(ins("read", 9, null))).toBe("23514");
    expect(await code(ins("read", 1, null, "short"))).toBe("23514");
    expect(await code(ins("write", 1, null))).toBe("23514");
    expect(await code(ins("write", 1, HQ2))).toBe("23514");
    await ins("write", 1, HQ);
    await ins("read", 2, null);
  });
});

describe("client roles see nothing", () => {
  // campuses is shared with the multi-campus module, which owns its read policy; it has its own test below
  const tables = ["departments", "school_groups", "group_schools", "group_memberships", "membership_roles", "approval_requests", "access_grants", "student_transfers", "guardian_verifications", "platform_support_sessions"];
  it("anon and signed-in users can neither read nor write any new table", async () => {
    for (const t of tables) {
      expect(await code(as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`select * from public.${t}`))), t).toBe("42501");
      expect(await code(as(db, { role: "anon" }, () => q(`select * from public.${t}`))), t).toBe("42501");
    }
    expect(await code(as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`select public.approval_decide($1, $2, $3, 'approved', '')`, [TA, TA, PRINCIPAL])))).toBe("42501");
    expect(await code(as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`select public.authz_expire_sweep()`)))).toBe("42501");
  });

  it("campuses: no anonymous access, no client writes, and only a member of the school reads its campuses", async () => {
    await q(`insert into public.campuses (tenant_id, code, name) values ($1, 'locked-check', 'Locked check')`, [TA]);
    expect(await code(as(db, { role: "anon" }, () => q(`select * from public.campuses`)))).toBe("42501");
    expect(await code(as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`insert into public.campuses (tenant_id, code, name) values ($1, 'by-client', 'By client')`, [TA])))).toBe("42501");
    const outsider = await as(db, { role: "authenticated", userId: "0a0a0a0a-0000-4000-8000-00000000dead" }, () => q(`select id from public.campuses`));
    expect(outsider).toEqual([]);
  });

  it("every decision is in the immutable audit log", async () => {
    const r = await q<{ action: string }>(`select distinct action from public.dpdp_audit_logs where resource_type in ('approval_requests', 'access_grants', 'membership_roles', 'guardian_verifications', 'student_transfers', 'platform_support_sessions')`);
    const actions = r.map((x) => x.action);
    for (const a of ["approval_requests.insert", "approval_requests.update", "access_grants.insert", "access_grants.update", "membership_roles.insert", "guardian_verifications.update", "student_transfers.insert", "platform_support_sessions.insert"]) expect(actions, a).toContain(a);
  });
});
