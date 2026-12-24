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
});
