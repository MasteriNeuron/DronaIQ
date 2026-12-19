/**
 * Shared harness for the Module 15 real-PostgreSQL suites.
 *
 * It builds a DISPOSABLE database on the server named by DATABASE_URL (a role that may CREATE DATABASE), applies the test
 * bootstrap (Supabase-style roles and auth.uid()) and every file in supabase/migrations in order, hands the suites a connected
 * admin client, and finally DROPS the database. A suite run therefore only passes when setup, every assertion, the EXPECTED NUMBER OF
 * ASSERTIONS and cleanup all succeed, and no unexpected exception escaped (see runSuite).
 * Synthetic data only. Nothing here reads real credentials or touches any non-disposable database.
 */
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");

export async function loadPg() {
  try { return await import("pg"); } catch { console.error("NOT RUN: the 'pg' package is not installed."); process.exit(2); }
}

export function adminUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("NOT RUN: set DATABASE_URL to a PostgreSQL 16 server role that may create databases (a disposable database is created and dropped per run).");
    process.exit(2);
  }
  return url;
}

function withDb(url, db) { const u = new URL(url); u.pathname = `/${db}`; return u.toString(); }

export async function createDatabase() {
  const { default: pg } = await loadPg();
  const base = adminUrl();
  const name = `m15_h_${randomBytes(5).toString("hex")}`;
  const admin = new pg.Client({ connectionString: withDb(base, "postgres") });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const url = withDb(base, name);
  admin.on("error", () => {});
  const setup = new pg.Client({ connectionString: url });
  setup.on("error", () => {});
  const dir = path.join(repo, "supabase", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  try {
    await setup.connect();
    await setup.query(readFileSync(path.join(here, "pg-bootstrap.sql"), "utf8"));
    for (const f of files) {
      try { await setup.query(readFileSync(path.join(dir, f), "utf8")); }
      catch (e) { throw new Error(`migration ${f} failed: ${e.message}`); }
    }
    // Idempotency of the follow-up migrations: applying each a second time must succeed.
    for (const f of ["20261219015002_m15_transport_remediation.sql", "20261219015003_m15_acceptance_guardian_rls.sql", "20261219015004_m15_notices_guardian_rls.sql"]) {
      try { await setup.query(readFileSync(path.join(dir, f), "utf8")); }
      catch (e) { throw new Error(`re-applying ${f} failed: ${e.message}`); }
    }
  } catch (e) {
    // A failed setup must not leak a database.
    await setup.end().catch(() => {});
    await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()", [name]).catch(() => {});
    await admin.query(`drop database if exists ${name}`).catch(() => {});
    await admin.end().catch(() => {});
    throw e;
  }
  const clients = new Set();
  return {
    pg: pg, name, url, setup, migrations: files.length,
    async connect() { const c = new pg.Client({ connectionString: url }); c.on("error", () => {}); await c.connect(); clients.add(c); return c; },
    async drop() {
      for (const c of clients) await c.end().catch(() => {});
      await setup.end().catch(() => {});
      await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()", [name]);
      await admin.query(`drop database ${name}`);
      const left = await admin.query("select 1 from pg_database where datname = $1", [name]);
      await admin.end();
      if (left.rowCount !== 0) throw new Error("cleanup failed: database still exists");
    },
  };
}

let counter = 0;
const tag = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
export const strongKey = (p = "k") => `${p}-${randomBytes(10).toString("hex")}`;

/** One synthetic school: tenant, active session, route on a vehicle, three stops, staff users and N students. */
export async function makeSchool(c, o = {}) {
  const t = tag();
  const q = async (sql, p) => (await c.query(sql, p)).rows;
  const user = async () => { const id = randomUUID(); await c.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.test`]); return id; };
  const [{ id: tenant }] = await q("insert into public.tenants (slug, board, name, status) values ($1, 'CBSE', $2, 'active') returning id", [`m15-${t}`, `M15 ${t}`]);
  const member = async (role) => { const id = await user(); await c.query("insert into public.tenant_memberships (tenant_id, user_id, role, status) values ($1, $2, $3, 'active')", [tenant, id, role]); return id; };
  const principal = await member("principal"), admin = await member("admin_staff"), admin2 = await member("admin_staff"), accountant = await member("accountant"), parent = await member("parent");
  const [{ id: session }] = await q("insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ($1, '2026-27', '2026-04-01', '2027-03-31', true, 'active') returning id", [tenant]);
  const seats = o.seats === undefined ? 2 : o.seats;
  const [{ id: vehicle }] = await q("insert into public.transport_vehicles (tenant_id, reg_no, seats, active) values ($1, $2, $3, true) returning id", [tenant, `DL${t.toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(8, "0").slice(0, 8)}`, seats]);
  const [{ id: driver }] = await q("insert into public.transport_staff (tenant_id, role, full_name, gender, vehicle_id, active) values ($1, 'driver', 'Harness Driver', 'male', $2, true) returning id", [tenant, vehicle]);
  const [{ id: route }] = await q("insert into public.transport_routes (tenant_id, route_code, name, vehicle_id, driver_id, status) values ($1, 'R1', 'Harness Route', $2, $3, 'active') returning id", [tenant, o.noVehicle ? null : vehicle, driver]);
  const stops = [];
  for (let i = 1; i <= 3; i++) stops.push((await q("insert into public.transport_stops (tenant_id, route_id, stop_order, name) values ($1, $2, $3, $4) returning id", [tenant, route, i, `Stop ${i}`]))[0].id);
  const students = [];
  for (let i = 0; i < (o.students ?? 4); i++) students.push((await q("insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1, $2, $3, '5-A') returning id", [tenant, `A${t}${i}`, `Student ${i}`]))[0].id);
  return { tenant, session, vehicle, driver, route, stops, students, users: { principal, admin, admin2, accountant, parent }, q, user, member };
}

export async function apply(c, s, actor, student, key, opts = {}) {
  const r = await c.query("select public.transport_apply_for_seat($1,$2,$3,$4,$5,$6,$7,$8,$9) as res",
    [s.tenant, actor, student, s.session, opts.route ?? s.route, opts.pickup ?? s.stops[0], opts.drop ?? s.stops[2], opts.access ?? false, key ?? strongKey("apply")]);
  return r.rows[0].res;
}
export const allocate = async (c, s, actor, appId, wl = true) => (await c.query("select public.transport_allocate_seat($1,$2,$3,$4) as res", [s.tenant, actor, appId, wl])).rows[0].res;

export function createRunner(name) {
  const results = []; let failed = 0;
  return {
    async test(title, fn) {
      try { await fn(); results.push(["PASS", title]); console.log(`  PASS  ${title}`); }
      catch (e) { failed++; results.push(["FAIL", title]); console.log(`  FAIL  ${title}\n        ${String(e.message ?? e).split("\n")[0]}`); }
    },
    get count() { return results.length; },
    summary() { const p = results.filter((r) => r[0] === "PASS").length; console.log(`\n${name}: ${p} passed, ${failed} failed, ${results.length} total`); return failed; },
  };
}

/**
 * The only way a Module 15 database suite may finish. It exits 0 ONLY when
 *   1. the disposable database was created and every migration applied,
 *   2. the body ran to completion without ANY exception (an error outside R.test is a failure, not a skipped check),
 *   3. every assertion passed AND exactly `expectedTests` assertions ran (a silently skipped or duplicated test is a failure),
 *   4. the disposable database was dropped and verified gone.
 * Unhandled rejections and uncaught exceptions are failures too. Anything else exits 1; "not run" (missing server) is exit 2.
 */
export async function runSuite({ name, expectedTests, body, before }) {
  if (!Number.isInteger(expectedTests) || expectedTests < 1) throw new Error("runSuite needs a positive integer expectedTests");
  const problems = [];
  const R = createRunner(name);
  const fatal = (kind) => (e) => { console.error(`${kind}:`, e?.stack ?? e); process.exit(1); };
  process.on("unhandledRejection", fatal("UNHANDLED REJECTION"));
  process.on("uncaughtException", fatal("UNCAUGHT EXCEPTION"));
  if (before) await before();
  let db = null;
  try {
    db = await createDatabase();
    await body({ db, R });
  } catch (e) {
    problems.push(`unexpected exception outside an assertion: ${String(e?.message ?? e).split("\n")[0]}`);
    console.error("SUITE ERROR:", e?.stack ?? e);
  }
  const failed = R.summary();
  if (failed) problems.push(`${failed} assertion(s) failed`);
  if (R.count !== expectedTests) problems.push(`expected ${expectedTests} assertions but ${R.count} ran`);
  if (db) {
    try { await db.drop(); console.log("cleanup: disposable database dropped"); }
    catch (e) { problems.push(`cleanup failed: ${e.message}`); console.error("CLEANUP FAILED:", e.message); }
  }
  for (const p of problems) console.error(`  PROBLEM: ${p}`);
  console.log(problems.length === 0 ? `PASS: ${name} (${R.count}/${expectedTests} assertions, no stray exception, cleanup verified)` : `FAIL: ${name}`);
  process.exit(problems.length === 0 ? 0 : 1);
}

export const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m ?? "not equal"}: got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`); };
export const ok = (v, m) => { if (!v) throw new Error(m ?? "expected truthy"); };
/** Expect a statement to fail with a SQLSTATE (and optionally a hint). */
export async function fails(promise, code, hint) {
  try { await promise; } catch (e) {
    if (code && e.code !== code) throw new Error(`expected SQLSTATE ${code} but got ${e.code}: ${e.message}`);
    if (hint && e.hint !== hint) throw new Error(`expected hint ${hint} but got ${e.hint}`);
    return e;
  }
  throw new Error(`expected failure${code ? ` ${code}` : ""} but the statement succeeded`);
}
/** Run work as the authenticated role with a given user (RLS applies); always rolls back. */
export async function asUser(c, userId, fn) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    return await fn(c);
  } finally { await c.query("rollback"); }
}
