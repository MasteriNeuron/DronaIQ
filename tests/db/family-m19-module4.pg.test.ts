import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { BOOTSTRAP } from "./harness";
import { pgEnabled } from "./pgReal";
import { S, TA, U, lib, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 19 against the REAL Module 4 contract (verified links, custody orders, category grants, revocation).
 * Module 4 lives on its own branch, so this runs only when M04_MIGRATIONS_DIR names that branch's supabase/migrations folder AND LIB_PG_URL names a
 * disposable local PostgreSQL server. Otherwise it is skipped (report: NOT RUN).
 */
const M04 = process.env.M04_MIGRATIONS_DIR;
const enabled = pgEnabled && !!M04;
const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as { code?: string }).code ?? String(e); } throw new Error("expected an error"); };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!enabled)("Module 19 against the real Module 4 guardian contract", () => {
  let client: InstanceType<typeof pg.Client>; let name = ""; let f: ReturnType<typeof lib>; let x: Exec;
  const url = (db: string) => { const u = new URL(process.env.LIB_PG_URL!); u.pathname = `/${db}`; return u.toString(); };
  const R = async (fn: string, args: Record<string, unknown>) => (await f.call(fn, args)) as Any;
  const fam = (fn: string, actor: string, extra: Record<string, unknown> = {}) => R(fn, { p_tenant_id: TA, p_actor_id: actor, ...extra });
  const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
  const kids = async (u: string) => ((await fam("family_children_v1", u)).children as Any[]).map((c) => c.student_id);
  const setStatus = (st: string) => x.q(`update public.student_guardians set verification_status = $1 where tenant_id = $2 and student_id = $3`, [st, TA, S.s1]);
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    name = `fam_m4_${Date.now().toString(36)}`;
    const admin = new pg.Client({ connectionString: url("postgres") }); await admin.connect(); await admin.query(`create database ${name}`); await admin.end();
    client = new pg.Client({ connectionString: url(name) }); await client.connect();
    await client.query(BOOTSTRAP.replace(/create role (\w+) nologin( bypassrls)?;/g, (_m, r, b) => `do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin${b ?? ""}; end if; end $$;`));
    const mine = join(process.cwd(), "supabase", "migrations");
    for (const n of readdirSync(mine).filter((n) => n.endsWith(".sql")).sort()) await client.query(readFileSync(join(mine, n), "utf8"));
    for (const n of readdirSync(M04!).filter((n) => /^2026122100007[0-3]_/.test(n)).sort()) await client.query(readFileSync(join(M04!, n), "utf8"));
    x = { q: async <T,>(sql: string, p: unknown[] = []) => (await client.query(sql, p)).rows as T[] };
    await seedLib(x); f = lib(x);
    await x.q(`insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('f0000000-0000-4000-8000-000000000001', $1, '2026-27', '2026-04-01', '2027-03-31', true, 'active')`, [TA]);
    await setStatus("verified");
  }, 240_000);
  afterAll(async () => {
    await client?.end().catch(() => undefined);
    const a = new pg.Client({ connectionString: url("postgres") }); await a.connect(); await a.query(`drop database if exists ${name} with (force)`); await a.end();
  }, 60_000);

  it("a verified link shows the child with every category; a student sees themself; a bare link on another child shows nothing", async () => {
    expect(await kids(U.parent1)).toEqual([S.s1]);
    const c = ((await fam("family_children_v1", U.parent1)).children as Any[])[0]!;
    expect(c.access.attendance).toBe(true); expect(c.access.fees).toBe(true);
    expect(await kids(U.student1)).toEqual([S.s1]);
    await x.q(`update public.student_guardians set verification_status = 'pending' where tenant_id = $1 and student_id = $2`, [TA, S.s2]);
    expect(await kids(U.parent2)).toEqual([]);
    expect(await kids(U.stranger)).toEqual([]);
  });

  it("pending, disputed and suspended links hide the child; the parent is told only that something is paused", async () => {
    for (const st of ["pending", "disputed"]) {
      await setStatus(st);
      expect(await kids(U.parent1), st).toEqual([]);
      expect((await fam("family_children_v1", U.parent1)).paused, st).toBe(1);
      expect(await code(fam("family_overview_v1", U.parent1, { p_student_id: S.s1 })), st).toBe("42501");
      expect(await kids(U.student1), `${st}: the child is unaffected`).toEqual([S.s1]);
    }
    await setStatus("verified");
    expect(await kids(U.parent1)).toEqual([S.s1]);
  });

  it("a category-only custody restriction hides that category and leaves the rest; a blanket one hides the child everywhere", async () => {
    const g = "40000000-0000-4000-8000-000000000a01";
    const order = async (kind: string, categories: string[]) => {
      const o = await R("create_fam_custody_order", A(U.principal, { p_student_id: S.s1, p_order_kind: "court_order", p_order_ref: `CASE-${kind}`, p_issued_by: "Synthetic Family Court",
        p_effective_from: day(-1), p_effective_to: null, p_document_ref: null, p_summary: "Synthetic order", p_supersedes_id: null }));
      await R("add_fam_restriction", A(U.principal, { p_order_id: o.order_id, p_guardian_id: g, p_kind: kind, p_categories: categories, p_blocks_emergency: false, p_note: null }));
      await R("activate_fam_custody_order", A(U.principal2, { p_order_id: o.order_id }));
      return o.order_id as string;
    };
    await order("category_block", ["attendance"]);
    const c = ((await fam("family_children_v1", U.parent1)).children as Any[])[0]!;
    expect(c.access.attendance).toBe(false); expect(c.access.timetable).toBe(true);
    expect(await code(fam("family_leave_list_v1", U.parent1, { p_student_id: S.s1 }))).toBe("42501");
    expect(await code(fam("family_leave_create_v1", U.parent1, { p_student_id: S.s1, p_from: day(2), p_to: day(3), p_reason: "Family function" }))).toBe("42501");
    expect((await fam("family_timetable_v1", U.parent1, { p_student_id: S.s1 })).enrolled).toBe(false);   // allowed, but the child has no enrolment here
    expect((await fam("family_overview_v1", U.parent1, { p_student_id: S.s1 })).attendance).toBeNull();
    // the existing reads follow
    const month = new Date().toISOString().slice(0, 7);
    expect(await R("attendance_my_summary", { p_tenant_id: TA, p_user_id: U.parent1, p_kind: "parent", p_month: month })).toEqual([]);
    expect(((await R("portal_parent", { p_tenant_id: TA, p_user_id: U.parent1, p_now: new Date().toISOString() })).children as Any[])[0]).not.toHaveProperty("latest_attendance");
    // a blanket order on top: the child disappears from every list
    await order("no_info_access", []);
    expect(await kids(U.parent1)).toEqual([]);
    expect(await R("sis_children_for_user", { p_tenant_id: TA, p_user_id: U.parent1 })).toEqual([]);
    expect(await R("family_student_ids_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_category: "fees" })).toEqual([]);
    expect(await kids(U.student1)).toEqual([S.s1]);                       // the student's own record is not a guardian matter
  });

  it("revoking the guardian link ends access at once, on the new screens and the old ones", async () => {
    await x.q(`update public.student_guardians set verification_status = 'verified' where tenant_id = $1 and student_id = $2`, [TA, S.s2]);
    expect(await kids(U.parent2)).toEqual([S.s2]);
    const link = (await x.q<{ id: string }>(`select id from public.student_guardians where tenant_id = $1 and student_id = $2`, [TA, S.s2]))[0]!.id;
    await R("revoke_guardian_link", A(U.principal, { p_link_id: link, p_reason: "Verified by the school office" }));
    expect(await kids(U.parent2)).toEqual([]);
    expect(await code(fam("family_overview_v1", U.parent2, { p_student_id: S.s2 }))).toBe("42501");
    expect(await R("sis_children_for_user", { p_tenant_id: TA, p_user_id: U.parent2 })).toEqual([]);
    expect(await kids(U.student2)).toEqual([S.s2]);
  });
});
