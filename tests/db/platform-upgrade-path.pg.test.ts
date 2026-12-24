import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { BOOTSTRAP } from "./harness";
import { COMMS_PG_URL, pgEnabled } from "./pgReal";

/**
 * Platform hardening, Priority 6: construction paths on a real PostgreSQL server (disposable and local only; enabled by the same *_PG_URL variables as the other real-database suites).
 *  1. Clean build: every migration, in version order, on an empty database.
 *  2. Upgrade: a database that already ran everything except Module 4 (as a school's database did before Module 4 was merged), then Module 4's six older versions are applied
 *     out of order, then the migrations that came after. This is the order `supabase db push --include-all` would use.
 * Each run creates and drops its own databases. Synthetic data only.
 */
const MIG = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(MIG).filter((n) => n.endsWith(".sql")).sort();
const M4 = files.filter((n) => /^2026122100007[0-5]_/.test(n));
const AFTER_M4_CUTOFF = "20261231000260";
const urlFor = (db: string) => { const u = new URL(COMMS_PG_URL!); u.pathname = `/${db}`; return u.toString(); };
const made: string[] = [];

async function fresh() {
  const name = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`; made.push(name);
  const a = new pg.Client({ connectionString: urlFor("postgres") }); await a.connect(); await a.query(`create database ${name}`); await a.end();
  const boot = BOOTSTRAP.replace(/create role (\w+) nologin( bypassrls)?;/g, (_m, r, b) => `do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin${b ?? ""}; end if; end $$;`);
  const c = new pg.Client({ connectionString: urlFor(name) }); await c.connect(); await c.query(boot);
  return c;
}
const apply = async (c: InstanceType<typeof pg.Client>, list: string[]) => { for (const f of list) { try { await c.query(readFileSync(join(MIG, f), "utf8")); } catch (e) { throw new Error(`${f}: ${(e as Error).message}`); } } };
const facts = async (c: InstanceType<typeof pg.Client>) => (await c.query(`select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'doc_parent_gate') gate,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'fam_contact_outbox_pump_v1') pump,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'ext_m4_pickup_block') pickup,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) no_rls,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and not c.relforcerowsecurity) not_forced`)).rows[0] as Record<string, string>;

afterAll(async () => {
  if (!pgEnabled) return;
  const a = new pg.Client({ connectionString: urlFor("postgres") }); await a.connect();
  for (const n of made) await a.query(`drop database if exists ${n} with (force)`);
  await a.end();
});

describe.skipIf(!pgEnabled)("migration construction paths (real PostgreSQL)", () => {
  it("clean build: all migrations apply in order on an empty database and the platform objects exist", async () => {
    const c = await fresh(); await apply(c, files);
    const f = await facts(c); await c.end();
    expect(Number(f.gate)).toBe(1); expect(Number(f.pump)).toBe(1); expect(Number(f.pickup)).toBe(1);
  }, 600_000);

  it("upgrade: Module 4's older versions applied after everything else, then the later migrations, give the same platform objects and the same table protection as the clean build", async () => {
    const before = files.filter((n) => !M4.includes(n) && n < AFTER_M4_CUTOFF);
    const after = files.filter((n) => !M4.includes(n) && n >= AFTER_M4_CUTOFF);
    const c = await fresh(); await apply(c, before);                       // the school's database before Module 4
    await apply(c, M4);                                                    // Module 4 arrives with older version numbers
    await apply(c, after);                                                 // the integration migrations
    const up = await facts(c); await c.end();
    const clean = await fresh(); await apply(clean, files); const cf = await facts(clean); await clean.end();
    expect(up).toEqual(cf);
    expect(Number(up.gate)).toBe(1); expect(Number(up.pickup)).toBe(1);
  }, 900_000);

  it("S13: the campus-aware student list works on real PostgreSQL: a campus-limited principal sees only their campus, a school-wide one all, a stranger nothing", async () => {
    const c = await fresh(); await apply(c, files);
    const T = "00000000-0000-4000-8000-0000000000a1", T2 = "00000000-0000-4000-8000-0000000000a2";
    const u = (n: number) => `10000000-0000-4000-8000-00000000000${n}`, cm = "30000000-0000-4000-8000-000000000001", cn = "30000000-0000-4000-8000-000000000002", cb = "30000000-0000-4000-8000-000000000003";
    await c.query(`insert into auth.users (id) values ('${u(1)}'), ('${u(2)}'), ('${u(3)}'), ('${u(4)}');
      insert into public.tenants (id, slug, board, name) values ('${T}', 'school-a', 'CBSE', 'School A'), ('${T2}', 'school-b', 'CBSE', 'School B');
      insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
        ('40000000-0000-4000-8000-000000000001', '${T}', '${u(1)}', 'principal', 'active'), ('40000000-0000-4000-8000-000000000002', '${T}', '${u(2)}', 'principal', 'active'),
        ('40000000-0000-4000-8000-000000000003', '${T}', '${u(3)}', 'principal', 'active');
      insert into public.campuses (id, tenant_id, code, name, status, is_primary) values ('${cm}', '${T}', 'main', 'Main', 'active', true), ('${cn}', '${T}', 'north', 'North', 'active', false), ('${cb}', '${T2}', 'main', 'B Main', 'active', true);
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) values
        ('${T}', '40000000-0000-4000-8000-000000000001', 'campus', null, '*'), ('${T}', '40000000-0000-4000-8000-000000000002', 'campus', '${cm}', null), ('${T}', '40000000-0000-4000-8000-000000000003', 'campus', '${cn}', null);
      insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values
        ('50000000-0000-4000-8000-000000000001', '${T}', 'M-1', 'Synthetic Main One', '5', 'active'), ('50000000-0000-4000-8000-000000000002', '${T}', 'M-2', 'Synthetic Main Two', '5', 'active'),
        ('50000000-0000-4000-8000-000000000003', '${T}', 'N-1', 'Synthetic North One', '5', 'active'), ('50000000-0000-4000-8000-000000000004', '${T2}', 'B-1', 'Synthetic B One', '5', 'active');
      insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) values
        ('${T}', '50000000-0000-4000-8000-000000000001', '${cm}', '2026-04-01'), ('${T}', '50000000-0000-4000-8000-000000000002', '${cm}', '2026-04-01'),
        ('${T}', '50000000-0000-4000-8000-000000000003', '${cn}', '2026-04-01'), ('${T2}', '50000000-0000-4000-8000-000000000004', '${cb}', '2026-04-01');`);
    const list = async (actor: string, filters = "{}") => (await c.query(`select public.sis_list_students_scoped_v1('${T}', '${actor}', '${filters}'::jsonb, 50, 0) r`)).rows[0].r as { total: number; items: { admission_no: string }[] };
    const main = await list(u(2)); expect(main.total).toBe(2); expect(main.items.map((i) => i.admission_no).sort()).toEqual(["M-1", "M-2"]);
    expect((await list(u(3))).items.map((i) => i.admission_no)).toEqual(["N-1"]);
    expect((await list(u(1))).total).toBe(3);
    expect((await list(u(2), `{"campus_id":"${cn}"}`))).toEqual({ total: 0, items: [] });
    expect((await list(u(2), `{"q":"N-1"}`)).total).toBe(0);
    expect((await list(u(4)))).toEqual({ total: 0, items: [] });
    await c.end();
  }, 600_000);

  it("S13 follow-up: detail, guardian directory and the Module 4 listing are campus-scoped on real PostgreSQL", async () => {
    const c = await fresh(); await apply(c, files);
    const T = "00000000-0000-4000-8000-0000000000a1";
    const u = (n: number) => `10000000-0000-4000-8000-00000000000${n}`, cm = "30000000-0000-4000-8000-000000000001", cn = "30000000-0000-4000-8000-000000000002";
    const s1 = "50000000-0000-4000-8000-000000000001", s2 = "50000000-0000-4000-8000-000000000002", gShared = "60000000-0000-4000-8000-000000000001", gNorth = "60000000-0000-4000-8000-000000000002";
    await c.query(`insert into auth.users (id) values ('${u(1)}'), ('${u(2)}'), ('${u(3)}');
      insert into public.tenants (id, slug, board, name) values ('${T}', 'school-a', 'CBSE', 'School A');
      insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('40000000-0000-4000-8000-000000000001', '${T}', '${u(1)}', 'principal', 'active'), ('40000000-0000-4000-8000-000000000002', '${T}', '${u(2)}', 'principal', 'active'), ('40000000-0000-4000-8000-000000000003', '${T}', '${u(3)}', 'parent', 'active');
      insert into public.campuses (id, tenant_id, code, name, status, is_primary) values ('${cm}', '${T}', 'main', 'Main', 'active', true), ('${cn}', '${T}', 'north', 'North', 'active', false);
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) values ('${T}', '40000000-0000-4000-8000-000000000001', 'campus', null, '*'), ('${T}', '40000000-0000-4000-8000-000000000002', 'campus', '${cm}', null);
      insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values ('${s1}', '${T}', 'M-1', 'Synthetic Main One', '5', 'active'), ('${s2}', '${T}', 'N-1', 'Synthetic North One', '5', 'active');
      insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) values ('${T}', '${s1}', '${cm}', '2026-04-01'), ('${T}', '${s2}', '${cn}', '2026-04-01');
      insert into public.guardians (id, tenant_id, full_name, phone) values ('${gShared}', '${T}', 'Synthetic Shared Guardian', '+919800000011'), ('${gNorth}', '${T}', 'Synthetic North Guardian', '+919800000012');
      insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ('${T}', '${s1}', '${gShared}', 'mother'), ('${T}', '${s2}', '${gShared}', 'mother'), ('${T}', '${s2}', '${gNorth}', 'father');`);
    const one = async (sql: string) => (await c.query(sql)).rows[0].r;
    expect(await one(`select public.sis_get_student_scoped_v1('${T}', '${u(2)}', '${s2}', false) r`)).toBeNull();
    expect((await one(`select public.sis_get_student_scoped_v1('${T}', '${u(2)}', '${s1}', false) r`)).admission_no).toBe("M-1");
    expect((await one(`select public.sis_get_student_scoped_v1('${T}', '${u(1)}', '${s2}', false) r`)).admission_no).toBe("N-1");
    expect(await one(`select public.sis_get_student_scoped_v1('${T}', '${u(3)}', '${s1}', false) r`)).toBeNull();
    const dir = await one(`select public.sis_list_guardians_scoped_v1('${T}', '${u(2)}', null, 50, 0) r`);
    expect(dir.total).toBe(1); expect(dir.items[0].children).toBe(1);
    expect((await one(`select public.sis_list_guardians_scoped_v1('${T}', '${u(1)}', null, 50, 0) r`)).total).toBe(2);
    const m4 = await one(`select public.list_fam_guardians('${T}', '${u(2)}', null, 'all', 50, 0) r`); expect(m4.total).toBe(1);
    expect((await one(`select public.fam_list_scoped_v1('${T}', '${u(2)}', 'links', '{}'::jsonb, 100) r`)).items).toHaveLength(1);
    expect((await one(`select public.fam_list_scoped_v1('${T}', '${u(1)}', 'links', '{}'::jsonb, 100) r`)).items).toHaveLength(3);
    await c.end();
  }, 600_000);
});
