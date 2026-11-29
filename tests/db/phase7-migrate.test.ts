import { afterEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMigrations, type MigrationClient } from "../../scripts/apply-migrations.mjs";

const REAL = join(process.cwd(), "supabase", "migrations");
/** Total migrations in the checkout; derived so a new migration never needs a hand-edited count here. */
const N = readdirSync(REAL).filter((f) => f.endsWith(".sql")).length;
const BOOTSTRAP = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;
const adapt = (db: PGlite): MigrationClient => ({ query: (s, p) => db.query(s, p) as never, exec: (s) => db.exec(s) });
const fresh = async () => { const db = new PGlite(); await db.exec(BOOTSTRAP); return db; };
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "mig-")); dirs.push(d); return d; };
const copyFirst = (n: number) => { const d = tmp(); for (const f of readdirSync(REAL).sort().slice(0, n)) cpSync(join(REAL, f), join(d, f)); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const count = async (db: PGlite) => Number((await db.query<{ n: number }>(`select count(*)::int n from dronaiq_ops.schema_migrations`)).rows[0]!.n);

describe("db:migrate runner (real migrations on real Postgres)", () => {
  it("applies every migration in strict numeric order, records them, and is a no-op the second time", async () => {
    const db = await fresh(), client = adapt(db);
    const first = await applyMigrations(client, { dir: REAL });
    expect(first.applied).toHaveLength(N);
    expect(first.applied).toEqual([...first.applied].sort());
    expect(first.applied[16]).toMatch(/000017_/); expect(first.applied[17]).toMatch(/000018_/); expect(first.applied[18]).toMatch(/000019_/); expect(first.applied[19]).toMatch(/000020_/); expect(first.applied[20]).toMatch(/000021_/); expect(first.applied[21]).toMatch(/000022_/);
    expect(await count(db)).toBe(N);
    const second = await applyMigrations(client, { dir: REAL });
    expect(second).toMatchObject({ applied: [], upToDate: true }); expect(await count(db)).toBe(N);
    await db.query(`select 1 from public.tenants limit 1`); await db.query(`select public.admin_attendance_anomalies('00000000-0000-4000-8000-0000000000a1')`).catch(() => undefined);
    await db.close();
  });
  it("applies only what is pending after a partial history", async () => {
    const db = await fresh(), client = adapt(db);
    expect((await applyMigrations(client, { dir: copyFirst(12) })).applied).toHaveLength(12);
    const r = await applyMigrations(client, { dir: REAL });
    expect(r.applied).toHaveLength(N - 12); expect(r.applied[0]).toMatch(/000013_/); await db.close();
  });
  it("refuses an applied migration whose contents changed", async () => {
    const db = await fresh(), client = adapt(db), d = copyFirst(3);
    await applyMigrations(client, { dir: d });
    const f = join(d, readdirSync(d).sort()[1]!); writeFileSync(f, readFileSync(f, "utf8") + "\n-- edited later\n");
    await expect(applyMigrations(client, { dir: d })).rejects.toThrow(/already applied but its contents have changed/); await db.close();
  });
  it("rolls back a failing migration, records nothing for it, and stops", async () => {
    const db = await fresh(), client = adapt(db), d = copyFirst(2);
    writeFileSync(join(d, "20261128000003_bad.sql"), "create table public.should_vanish (id int); select no_such_function();");
    writeFileSync(join(d, "20261128000004_never.sql"), "create table public.never_runs (id int);");
    await expect(applyMigrations(client, { dir: d })).rejects.toThrow(/000003_bad\.sql failed and was rolled back/);
    expect(await count(db)).toBe(2);
    expect((await db.query(`select to_regclass('public.should_vanish') is null as gone`)).rows[0]).toEqual({ gone: true });
    expect((await db.query(`select to_regclass('public.never_runs') is null as gone`)).rows[0]).toEqual({ gone: true }); await db.close();
  });
  it("will not guess on a database that already has tables but no history; --baseline-through records them without running", async () => {
    const db = await fresh(), client = adapt(db);
    await applyMigrations(client, { dir: copyFirst(10) });
    await db.exec(`drop schema dronaiq_ops cascade`); // simulate "applied by hand, no history"
    await expect(applyMigrations(client, { dir: REAL })).rejects.toThrow(/--baseline-through/);
    const r = await applyMigrations(client, { dir: REAL, baselineThrough: 10 });
    expect(r.baselined).toHaveLength(10); expect(r.applied).toHaveLength(N - 10); expect(await count(db)).toBe(N);
    expect((await db.query(`select count(*)::int n from dronaiq_ops.schema_migrations where baselined`)).rows[0]).toEqual({ n: 10 }); await db.close();
  });
  it("--dry-run reports the plan and applies nothing", async () => {
    const db = await fresh(), client = adapt(db), lines: string[] = [];
    const r = await applyMigrations(client, { dir: REAL, dryRun: true, log: (m) => lines.push(m) });
    expect(r.applied).toEqual([]); expect(r.pending).toHaveLength(N); expect(lines[0]).toMatch(/would apply\s+20261128000001_/);
    expect((await db.query(`select to_regclass('public.tenants') is null as none`)).rows[0]).toEqual({ none: true }); await db.close();
  });
  it("rejects a database whose history names a migration this checkout does not have", async () => {
    const db = await fresh(), client = adapt(db);
    await applyMigrations(client, { dir: copyFirst(3) });
    await expect(applyMigrations(client, { dir: copyFirst(2) })).rejects.toThrow(/not in supabase\/migrations/); await db.close();
  });
  it("keeps the tracking table away from the API roles", async () => {
    const db = await fresh(); await applyMigrations(adapt(db), { dir: copyFirst(1) });
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await expect(db.query(`select * from dronaiq_ops.schema_migrations`)).rejects.toThrow(/permission denied/);
      await db.exec(`reset role`);
    }
    await db.close();
  });
});
