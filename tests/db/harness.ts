import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(process.cwd(), "supabase", "migrations");

/** Minimal stand-in for the Supabase-provided roles, auth schema and auth.uid(). */
export const BOOTSTRAP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  -- Mirror Supabase's permissive defaults so the migrations must actively revoke them.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

export type Actor = { role: "anon" | "authenticated" | "service_role"; userId?: string };

/** A database with every migration applied, or only those whose file name sorts before `before` (to test a migration against existing data). */
export async function createDb(opts: { before?: string; pending?: boolean } = {}) {
  const db = new PGlite();
  await db.exec(BOOTSTRAP);
  // `pending: true` also applies supabase/pending (SQL written but not yet applied to production). Files from both folders run in
  // ONE order by file name, as the real runner does, so a pending file that predates later migrations runs before them.
  const all = [
    ...migrationFiles().filter((n) => !opts.before || n < opts.before).map((n) => ({ n, dir: MIGRATIONS })),
    ...(opts.pending ? pendingFiles().map((n) => ({ n, dir: PENDING })) : []),
  ].sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
  for (const f of all) await db.exec(readFileSync(join(f.dir, f.n), "utf8"));
  return db;
}

const PENDING = join(process.cwd(), "supabase", "pending");
export const pendingFiles = () => { try { return readdirSync(PENDING).filter((n) => n.endsWith(".sql")).sort(); } catch { return []; } };

export const migrationFiles = () => readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
/** Applies one migration file to an existing database. */
export async function applyMigration(db: PGlite, name: string) {
  await db.exec(readFileSync(join(MIGRATIONS, name), "utf8"));
}

/** Runs `fn` as the given Postgres role with JWT claims, then restores superuser. */
export async function as<T>(db: PGlite, actor: Actor, fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [actor.userId ?? ""]);
  await db.exec(`set role ${actor.role}`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

export async function denied(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
  throw new Error("expected the statement to be denied, but it succeeded");
}
