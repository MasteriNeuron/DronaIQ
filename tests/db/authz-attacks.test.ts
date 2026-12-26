import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { as, createDb, denied, pendingFiles } from "./harness";

// INDEPENDENT AUDIT TESTS for PR #47 (migration 061). Not part of the PR. Each test states the SECURE expectation;
// a failure is a confirmed finding. Names start with the finding id.
const TA = "00000000-0000-4000-8000-0000000000a1", TB = "00000000-0000-4000-8000-0000000000b1";
const U = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PRINCIPAL = U(1), TEACHER = U(2), ACCOUNTANT = U(3), OTHER_PRINCIPAL = U(4), STRANGER = U(5);
const ID = (p: string, n: number) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const M = (n: number) => ID("2", n);
const SESSION = ID("3", 1), STAFF_T = ID("4", 1), STAFF_A = ID("4", 2), STAFF_P = ID("4", 3);
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const code = (p: Promise<unknown>) => denied(p);
const SETUP = () => `
  insert into auth.users (id) values ${[PRINCIPAL, TEACHER, ACCOUNTANT, OTHER_PRINCIPAL, STRANGER].map((u) => `('${u}')`).join(",")};
  insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
  insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
    ('${M(1)}', '${TA}', '${PRINCIPAL}', 'principal', 'active'), ('${M(2)}', '${TA}', '${TEACHER}', 'teacher', 'active'),
    ('${M(3)}', '${TA}', '${ACCOUNTANT}', 'accountant', 'active'), ('${M(4)}', '${TB}', '${OTHER_PRINCIPAL}', 'principal', 'active');
  insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on) values ('${SESSION}', '${TA}', '2026-27', '2026-04-01', '2027-03-31');
  insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values
    ('${STAFF_T}', '${TA}', '${TEACHER}', 'T1', 'Teacher One'), ('${STAFF_A}', '${TA}', '${ACCOUNTANT}', 'A1', 'Accountant One'), ('${STAFF_P}', '${TA}', '${PRINCIPAL}', 'P1', 'Principal One');`;

beforeAll(async () => {
  db = await createDb();
  await db.exec(SETUP());
  for (const f of pendingFiles()) await db.exec(readFileSync(join(process.cwd(), "supabase", "pending", f), "utf8"));
});

describe("AUD-SOD separation of duties (database level)", () => {
  it("AUD-SOD-1 a leave request cannot be INSERTED already approved by its own applicant", async () => {
    const c = await code(q(`insert into public.staff_leave_requests (tenant_id, academic_session_id, staff_id, leave_type, starts_on, ends_on, total_days, reason, status, reviewed_by)
      values ($1,$2,$3,'cl','2026-12-21','2026-12-21',1,'self-approved','approved',$4)`, [TA, SESSION, STAFF_P, PRINCIPAL]));
    expect(c).not.toBe("none");
  });
  it("AUD-SOD-2 a payroll run cannot be INSERTED already approved by its own preparer", async () => {
    const c = await code(q(`insert into public.payroll_runs (tenant_id, academic_session_id, pay_year, pay_month, status, prepared_by, approved_by) values ($1,$2,2026,11,'approved',$3,$3)`, [TA, SESSION, ACCOUNTANT]));
    expect(c).not.toBe("none");
  });
  it("AUD-SOD-3 a payroll run cannot skip 'approved' and go straight to 'locked' with the preparer as approver", async () => {
    const [r] = await q<{ id: string }>(`insert into public.payroll_runs (tenant_id, academic_session_id, pay_year, pay_month, status, prepared_by) values ($1,$2,2026,10,'pending_approval',$3) returning id`, [TA, SESSION, ACCOUNTANT]);
    const c = await code(q(`update public.payroll_runs set status='locked', approved_by=$2 where id=$1`, [r!.id, ACCOUNTANT]));
    expect(c).not.toBe("none");
  });
  it("AUD-SOD-4 an already-approved payroll run cannot have approved_by rewritten to the preparer", async () => {
    const [r] = await q<{ id: string }>(`insert into public.payroll_runs (tenant_id, academic_session_id, pay_year, pay_month, status, prepared_by) values ($1,$2,2026,9,'pending_approval',$3) returning id`, [TA, SESSION, ACCOUNTANT]);
    await q(`update public.payroll_runs set status='approved', approved_by=$2 where id=$1`, [r!.id, PRINCIPAL]);
    const c = await code(q(`update public.payroll_runs set approved_by=$2 where id=$1`, [r!.id, ACCOUNTANT]));
    expect(c).not.toBe("none");
  });
  it("AUD-SOD-5 approved_by / reviewed_by must be an active member of the same school (not a stranger or other school)", async () => {
    const [r] = await q<{ id: string }>(`insert into public.payroll_runs (tenant_id, academic_session_id, pay_year, pay_month, status, prepared_by) values ($1,$2,2026,8,'pending_approval',$3) returning id`, [TA, SESSION, ACCOUNTANT]);
    const c = await code(q(`update public.payroll_runs set status='approved', approved_by=$2 where id=$1`, [r!.id, STRANGER]));
    expect(c).not.toBe("none");
  });
});

describe("AUD-TEN tenant boundary of approval_decide", () => {
  const open = async (tenant: string, requester: string, kind: string, payload: object) =>
    (await q<{ id: string }>(`insert into public.approval_requests (tenant_id, kind, subject_type, title, payload, requested_by) values ($1,$2,$2,'Request for approval',$3,$4) returning id`, [tenant, kind, JSON.stringify(payload), requester]))[0]!.id;
  it("AUD-TEN-1 an access_grant payload naming another school's membership is rolled back", async () => {
    const id = await open(TA, ACCOUNTANT, "access_grant", { membership_id: M(4), user_id: OTHER_PRINCIPAL, permission: "exams:read", days: 3 });
    expect(await code(q(`select public.approval_decide($1,$2,$3,'approved','')`, [TA, id, PRINCIPAL]))).not.toBe("none");
    expect((await q<{ n: number }>(`select count(*)::int n from public.access_grants where user_id=$1`, [OTHER_PRINCIPAL]))[0]!.n).toBe(0);
  });
  it("AUD-TEN-2 an actor from school B cannot decide school A's request", async () => {
    const id = await open(TA, ACCOUNTANT, "leave", {});
    expect(await code(q(`select public.approval_decide($1,$2,$3,'approved','')`, [TA, id, OTHER_PRINCIPAL]))).not.toBe("none");
  });
  it("AUD-TEN-3 a deciding actor with only the teacher role can still decide at DB level (permission is enforced only in TypeScript)", async () => {
    const id = await open(TA, ACCOUNTANT, "promotion", {});
    // SECURE expectation: DB refuses a teacher approving a promotion. Expected to FAIL = finding (DB trusts caller).
    expect(await code(q(`select public.approval_decide($1,$2,$3,'approved','')`, [TA, id, TEACHER]))).not.toBe("none");
  });
  it("AUD-TEN-4 a temporary grant cannot carry a non-delegable permission such as access:grant or org:manage", async () => {
    const id = await open(TA, ACCOUNTANT, "access_grant", { membership_id: M(3), user_id: ACCOUNTANT, permission: "access:grant", days: 30, scope_kind: "school" });
    const c = await code(q(`select public.approval_decide($1,$2,$3,'approved','')`, [TA, id, PRINCIPAL]));
    expect(c).not.toBe("none"); // FAIL = DB accepts any permission string; only TS RAISE_SCHEMA guards
  });
  it("AUD-TEN-5 scope_ref of a grant must belong to the school", async () => {
    const c = await code(q(`insert into public.access_grants (tenant_id, membership_id, user_id, permission, scope_kind, scope_ref, reason, granted_by, expires_at)
      values ($1,$2,$3,'exams:read','section',$4,'Cover class', $5, now()+interval '2 days')`, [TA, M(3), ACCOUNTANT, ID("9", 1), PRINCIPAL]));
    expect(c).not.toBe("none"); // FAIL = dangling / foreign scope_ref accepted
  });
  it("AUD-TEN-6 a requester cannot flood identical pending requests", async () => {
    await open(TA, ACCOUNTANT, "leave", { n: 1 });
    await code(open(TA, ACCOUNTANT, "leave", { n: 1 })); // the second identical request is refused
    const n = (await q<{ n: number }>(`select count(*)::int n from public.approval_requests where tenant_id=$1 and kind='leave' and requested_by=$2 and status='pending' and payload->>'n'='1'`, [TA, ACCOUNTANT]))[0]!.n;
    expect(n).toBeLessThanOrEqual(1); // FAIL = no dedupe because subject_id is null
  });
});

describe("AUD-AUDIT audit trail", () => {
  it("AUD-AUDIT-1 creation of a request / grant records WHO created it", async () => {
    const rows = await q<{ action: string; actor_user_id: string | null }>(`select action, actor_user_id from public.dpdp_audit_logs where resource_type in ('approval_requests','access_grants') and action like '%.insert'`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.actor_user_id !== null)).toBe(true); // FAIL = actor lost on create under service_role
  });
  it("AUD-AUDIT-2 group tables are audited", async () => {
    const t = await q<{ t: string }>(`select distinct tgrelid::regclass::text t from pg_trigger where not tgisinternal and tgfoid::regproc::text like '%authz_audit%'`);
    const audited = t.map((x) => x.t);
    for (const n of ["school_groups", "group_schools", "group_memberships", "campuses", "departments"]) expect(audited.join(",")).toContain(n);
  });
});

describe("AUD-PRIV privileges and definer hygiene of everything 061 added", () => {
  it("AUD-PRIV-1 no new function is callable by anon or PUBLIC; authenticated only where intended", async () => {
    const fn = await q<{ n: string; args: string; acl: string | null; secdef: boolean; cfg: string[] | null }>(`
      select p.proname n, pg_get_function_identity_arguments(p.oid) args, p.proacl::text acl, p.prosecdef secdef, p.proconfig cfg
      from pg_proc p join pg_namespace s on s.oid=p.pronamespace
      where s.nspname in ('public','private') and p.proname in ('approval_decide','authz_expire_sweep','has_access_grant','authz_audit','membership_roles_guard','approval_requests_guard','access_grants_guard','guardian_verification_guard','sod_leave_review','sod_payroll_approval','sod_substitution')`);
    console.log("NEWFUNCS", JSON.stringify(fn));
    for (const f of fn) {
      expect(f.secdef, f.n).toBe(true);
      expect((f.cfg ?? []).join(","), f.n).toMatch(/search_path/);
      expect(f.acl ?? "", f.n).not.toMatch(/(^|[{,])=X/);       // PUBLIC
      expect(f.acl ?? "", f.n).not.toMatch(/anon=X/);
    }
  });
  it("AUD-PRIV-2 trigger functions are not directly executable by authenticated", async () => {
    for (const f of ["authz_audit", "membership_roles_guard", "approval_requests_guard", "access_grants_guard", "guardian_verification_guard", "sod_leave_review", "sod_payroll_approval", "sod_substitution"]) {
      const r = await q<{ ok: boolean }>(`select has_function_privilege('authenticated', p.oid, 'execute') ok from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='private' and p.proname=$1`, [f]);
      expect(r[0]?.ok, f).toBe(false);
    }
  });
  it("AUD-PRIV-3 no client role holds any privilege on the 11 new tables", async () => {
    for (const t of ["campuses","departments","school_groups","group_schools","group_memberships","membership_roles","approval_requests","access_grants","student_transfers","guardian_verifications","platform_support_sessions"]) {
      for (const r of ["anon", "authenticated"]) {
        // the one exception: the multi-campus module lets a signed-in member read campuses through its scoped policy
        const read = t === "campuses" && r === "authenticated" ? "false" : `has_table_privilege('${r}','public.${t}','select')`;
        const ok = (await q<{ ok: boolean }>(`select (${read} or has_table_privilege('${r}','public.${t}','insert') or has_table_privilege('${r}','public.${t}','update') or has_table_privilege('${r}','public.${t}','delete')) ok`))[0]!.ok;
        expect(ok, `${r} ${t}`).toBe(false);
      }
      expect((await q<{ f: boolean }>(`select relforcerowsecurity f from pg_class where oid='public.${t}'::regclass`))[0]!.f, t).toBe(true);
    }
  });
  it("AUD-PRIV-4 authenticated cannot read another person's access_grant through has_access_grant", async () => {
    const [g] = await q<{ id: string }>(`insert into public.access_grants (tenant_id, membership_id, user_id, permission, reason, granted_by, expires_at) values ($1,$2,$3,'exams:read','Cover',$4,now()+interval '2 days') returning id`, [TA, M(3), ACCOUNTANT, PRINCIPAL]);
    expect(g).toBeTruthy();
    const mine = await as(db, { role: "authenticated", userId: TEACHER }, () => q<{ ok: boolean }>(`select private.has_access_grant('${TA}','exams:read') ok`));
    expect(mine[0]!.ok).toBe(false);
  });
  it("AUD-PRIV-5 indexes exist for the hot RLS path (membership_roles lookup by user+tenant)", async () => {
    const ix = await q<{ d: string }>(`select indexdef d from pg_indexes where tablename='membership_roles'`);
    console.log("MR_INDEXES", JSON.stringify(ix.map((i) => i.d)));
    expect(ix.some((i) => /user_id/.test(i.d) && /tenant_id/.test(i.d))).toBe(true);
  });
});

describe("AUD-ROLL rollback script returns the catalog to its pre-061 shape", () => {
  const snap = async (d: PGlite) => {
    const r = async (s: string) => (await d.query<Record<string, unknown>>(s)).rows.map((x) => JSON.stringify(x));
    return {
      tables: await r(`select tablename from pg_tables where schemaname='public' order by 1`),
      cols: await r(`select table_name, column_name, data_type, is_nullable from information_schema.columns where table_schema='public' order by 1,2`),
      cons: await r(`select conrelid::regclass::text t, conname, pg_get_constraintdef(oid) d from pg_constraint where connamespace='public'::regnamespace order by 1,2`),
      funcs: await r(`select s.nspname, p.proname, pg_get_function_identity_arguments(p.oid) a, md5(pg_get_functiondef(p.oid)) b, p.proacl::text acl from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname in ('public','private') order by 1,2,3`),
      trigs: await r(`select tgrelid::regclass::text t, tgname from pg_trigger where not tgisinternal order by 1,2`),
      idx: await r(`select indexname from pg_indexes where schemaname='public' order by 1`),
      pol: await r(`select tablename, policyname from pg_policies where schemaname='public' order by 1,2`),
    };
  };
  it("AUD-ROLL-1 061 then rollback == never applied", async () => {
    const before = await createDb();
    await before.exec(SETUP());
    const after = await createDb();
    await after.exec(SETUP());
    for (const f of pendingFiles()) await after.exec(readFileSync(join(process.cwd(), "supabase", "pending", f), "utf8"));
    await after.exec(readFileSync(join(process.cwd(), "supabase", "rollback", "20261217000061_062_authz_rollback.sql"), "utf8"));
    const a = await snap(before), b = await snap(after);
    for (const k of Object.keys(a) as (keyof typeof a)[]) {
      const onlyBefore = a[k].filter((x) => !b[k].includes(x)), onlyAfter = b[k].filter((x) => !a[k].includes(x));
      if (onlyBefore.length || onlyAfter.length) console.log("DIFF", k, JSON.stringify({ onlyBefore, onlyAfter }).slice(0, 1500));
      expect(onlyBefore.length + onlyAfter.length, k).toBe(0);
    }
  });
});
