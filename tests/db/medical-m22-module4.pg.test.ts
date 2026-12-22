import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { BOOTSTRAP } from "./harness";
import { pgEnabled } from "./pgReal";
import { S, TA, U, lib, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 22 against the REAL Module 4 contract: only a verified, unrestricted guardian sees the medical summary or is told about an incident.
 * Module 4 lives on its own branch, so this runs only when M04_MIGRATIONS_DIR names that branch's supabase/migrations folder AND LIB_PG_URL names a
 * disposable local PostgreSQL server. Otherwise it is skipped (report: NOT RUN).
 */
const M04 = process.env.M04_MIGRATIONS_DIR;
const enabled = pgEnabled && !!M04;
const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as { code?: string }).code ?? String(e); } throw new Error("expected an error"); };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!enabled)("Module 22 against the real Module 4 guardian contract", () => {
  let client: InstanceType<typeof pg.Client>; let name = ""; let f: ReturnType<typeof lib>; let x: Exec;
  const url = (db: string) => { const u = new URL(process.env.LIB_PG_URL!); u.pathname = `/${db}`; return u.toString(); };
  const R = async (fn: string, args: Record<string, unknown>) => (await f.call(fn, args)) as Any;
  const fam = (fn: string, actor: string, extra: Record<string, unknown> = {}) => R(fn, { p_tenant_id: TA, p_actor_id: actor, ...extra });
  const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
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

  const G = "40000000-0000-4000-8000-000000000a01";
  const NURSE = U.admin;
  const t = (fn: string, actor: string, extra: Record<string, unknown> = {}) => R(fn, { p_tenant_id: TA, p_actor_id: actor, ...extra });
  const notices = async () => (await x.q<{ n: string }>(`select count(*)::text n from public.med_notices where guardian_id = $1`, [G]))[0]!.n;
  const incident = (sev = "serious") => t("incident_report_v1", NURSE, { p_student_id: S.s1, p: { kind: "injury", severity: sev, description: `Synthetic fall at break ${Math.random()}`, idempotency_key: `k-${Math.random().toString(36).slice(2, 12)}` } });
  const order = async (kind: string) => {
    const o = await R("create_fam_custody_order", A(U.principal, { p_student_id: S.s1, p_order_kind: "court_order", p_order_ref: `CASE-${kind}`, p_issued_by: "Synthetic Family Court", p_effective_from: day(-1), p_effective_to: null, p_document_ref: null, p_summary: "Synthetic order", p_supersedes_id: null }));
    await R("add_fam_restriction", A(U.principal, { p_order_id: o.order_id, p_guardian_id: G, p_kind: kind, p_categories: [], p_blocks_emergency: false, p_note: null }));
    await R("activate_fam_custody_order", A(U.principal2, { p_order_id: o.order_id }));
    return o.order_id as string;
  };

  it("a verified guardian with the health grant sees the medical summary and is told about an incident", async () => {
    await x.q(`insert into public.med_designations (tenant_id, user_id, role, granted_by) values ($1, $2, 'medical', $3)`, [TA, NURSE, U.principal]);
    await t("medical_condition_save_v1", NURSE, { p_student_id: S.s1, p: { kind: "allergy", name: "Synthetic Allergen", severity: "severe" } });
    expect((await t("medical_parent_view_v1", U.parent1, { p_student_id: S.s1 })).conditions[0].name).toBe("Synthetic Allergen");
    await incident(); expect(await notices()).toBe("1");
  });
  it("a no-contact order stops notices but not the summary; a no-information order stops the summary too", async () => {
    await order("no_contact");
    await incident("critical"); expect(await notices()).toBe("1");
    expect((await t("medical_parent_view_v1", U.parent1, { p_student_id: S.s1 })).conditions.length).toBe(1);
    await order("no_info_access");
    expect(await code(t("medical_parent_view_v1", U.parent1, { p_student_id: S.s1 }))).toBe("P0404");
  });
  it("a link that is not verified sees nothing and is told nothing", async () => {
    await x.q(`update public.fam_custody_restrictions set status = 'lifted'`);
    expect((await t("medical_parent_view_v1", U.parent1, { p_student_id: S.s1 })).student_id).toBe(S.s1);
    await setStatus("pending");
    expect(await code(t("medical_parent_view_v1", U.parent1, { p_student_id: S.s1 }))).toBe("P0404");
    const before = await notices(); await incident(); expect(await notices()).toBe(before);
    await setStatus("verified");
  });
  it("without the health grant the summary is hidden, but a verified guardian is still told about an urgent incident (no detail)", async () => {
    await x.q(`update public.fam_access_grants set allowed = false where category = 'health'`);
    expect(await code(t("medical_parent_view_v1", U.parent1, { p_student_id: S.s1 }))).toBe("P0404");
    const before = Number(await notices()); await incident("serious"); expect(Number(await notices())).toBe(before + 1);
    const n = await x.q<{ body: string }>(`select body from public.in_app_notifications where user_id = $1 order by created_at desc limit 1`, [U.parent1]);
    expect(n[0]!.body).not.toMatch(/fall|allerg/i);
  });
});
