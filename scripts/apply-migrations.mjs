/* One-command migration runner.
 *   npm run db:migrate                              apply every pending file in supabase/migrations, in order
 *   npm run db:migrate -- --status                  show what is applied / pending (applies nothing; only creates the empty tracking table)
 *   npm run db:migrate -- --dry-run                 same as --status plus the order it would run in
 *   npm run db:migrate -- --baseline-through 10     first run on a database that already has 001-010: record them as applied without running them
 *   npm run db:migrate -- --baseline-through-version 20261217000060   same, but by FULL 14-digit version: every file up to and including that version. Use this when the numbers at the end of the versions are not in order (they are not, after 20261217).
 * DATABASE_URL comes from the environment or .env.local. Use the DIRECT connection (port 5432) or Supabase's session pooler, not the 6543 transaction pooler.
 * Applied files are recorded in dronaiq_ops.schema_migrations with a SHA-256 checksum; an applied file that was edited afterwards stops the run.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const FILE = /^(\d{14})_([a-z0-9_]+)\.sql$/;
const LOCK_KEY = 727274; // arbitrary, fixed: two runners can never interleave

export const sequenceOf = (version) => Number(version.slice(-6));
const sha = (s) => createHash("sha256").update(s).digest("hex");

/** Minimal .env parser: KEY=VALUE, optional quotes, # comments. Never overrides variables that are already set. */
export function parseEnvFile(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

export function loadMigrationFiles(dir) {
  const files = readdirSync(dir).filter((n) => n.endsWith(".sql")).map((name) => {
    const m = FILE.exec(name);
    if (!m) throw new Error(`Unexpected file in migrations folder: ${name} (expected <14-digit version>_<name>.sql)`);
    const sql = readFileSync(join(dir, name), "utf8");
    return { version: m[1], name, sql, checksum: sha(sql) };
  }).sort((a, b) => (BigInt(a.version) < BigInt(b.version) ? -1 : 1));
  if (new Set(files.map((f) => f.version)).size !== files.length) throw new Error("Two migration files share a version number.");
  return files;
}

const SETUP = `
  create schema if not exists dronaiq_ops;
  create table if not exists dronaiq_ops.schema_migrations (
    version    text primary key,
    name       text not null,
    checksum   text not null,
    baselined  boolean not null default false,
    applied_at timestamptz not null default now()
  );
  alter table dronaiq_ops.schema_migrations enable row level security;
  revoke all on schema dronaiq_ops from public;
  revoke all on table dronaiq_ops.schema_migrations from public;
  do $$ begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
      revoke all on schema dronaiq_ops from anon;
      revoke all on table dronaiq_ops.schema_migrations from anon;
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      revoke all on schema dronaiq_ops from authenticated;
      revoke all on table dronaiq_ops.schema_migrations from authenticated;
    end if;
  end $$;
`;

/**
 * client: { query(sql, params?) -> { rows }, exec(sql) }   (pg and PGlite both fit through a tiny adapter)
 * Returns { applied, baselined, pending, upToDate }. Throws on checksum drift, missing baseline, or a failing migration (that file is rolled back).
 */
export async function applyMigrations(client, { dir, baselineThrough, baselineThroughVersion, dryRun = false, log = () => {} }) {
  const files = loadMigrationFiles(dir);
  await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
  try {
    // A dry run or status check must not write anything, not even the tracking table: if it does not exist yet, read it as empty.
    let trackingExists = true;
    if (dryRun) trackingExists = Boolean((await client.query("select to_regclass('dronaiq_ops.schema_migrations') is not null as present")).rows[0]?.present);
    else await client.exec(SETUP);
    const have = new Map(trackingExists ? (await client.query("select version, checksum from dronaiq_ops.schema_migrations")).rows.map((r) => [r.version, r.checksum]) : []);
    for (const f of files) {
      if (have.has(f.version) && have.get(f.version) !== f.checksum) {
        throw new Error(`${f.name} was already applied but its contents have changed. Never edit an applied migration: add a new one instead.`);
      }
    }
    const known = new Set(files.map((f) => f.version));
    for (const v of have.keys()) if (!known.has(v)) throw new Error(`Database has migration ${v} that is not in supabase/migrations. Is this the right project and the right checkout?`);

    const result = { applied: [], baselined: [], pending: [], upToDate: false };
    if (have.size === 0 && baselineThrough === undefined && baselineThroughVersion === undefined) {
      const existing = (await client.query("select to_regclass('public.tenants') is not null as present")).rows[0]?.present;
      if (existing) throw new Error("This database already has DronaIQ tables but no migration history. Re-run with --baseline-through <N> where N is the last migration number already applied (for example 10).");
    }
    if (baselineThrough !== undefined || baselineThroughVersion !== undefined) {
      if (have.size > 0) throw new Error("--baseline-through is only for a database with no recorded history.");
      if (baselineThrough !== undefined && baselineThroughVersion !== undefined) throw new Error("Use either --baseline-through or --baseline-through-version, not both.");
      const upto = baselineThroughVersion !== undefined
        ? files.filter((f) => BigInt(f.version) <= BigInt(baselineThroughVersion))
        : files.filter((f) => sequenceOf(f.version) <= baselineThrough);
      if (upto.length === 0) throw new Error(`--baseline-through ${baselineThroughVersion ?? baselineThrough} matches no migration file.`);
      if (baselineThroughVersion !== undefined && !files.some((f) => f.version === baselineThroughVersion)) throw new Error(`--baseline-through-version ${baselineThroughVersion} is not the version of any migration file.`);
      for (const f of upto) {
        result.baselined.push(f.name);
        if (!dryRun) { await client.query("insert into dronaiq_ops.schema_migrations (version, name, checksum, baselined) values ($1,$2,$3,true)", [f.version, f.name, f.checksum]); have.set(f.version, f.checksum); }
        else have.set(f.version, f.checksum);
      }
      log(`Baselined ${upto.length} file(s) as already applied (not executed).`);
    }

    const pending = files.filter((f) => !have.has(f.version));
    result.pending = pending.map((f) => f.name);
    if (pending.length === 0) { result.upToDate = true; log("Database is up to date."); return result; }
    if (dryRun) { for (const f of pending) log(`would apply  ${f.name}`); return result; }

    for (const f of pending) {
      log(`applying     ${f.name}`);
      try {
        await client.exec("begin");
        await client.exec(f.sql);
        await client.query("insert into dronaiq_ops.schema_migrations (version, name, checksum) values ($1,$2,$3)", [f.version, f.name, f.checksum]);
        await client.exec("commit");
      } catch (e) {
        try { await client.exec("rollback"); } catch { /* connection may already be aborted */ }
        throw new Error(`${f.name} failed and was rolled back: ${e.message}`);
      }
      result.applied.push(f.name);
    }
    log(`Done: ${result.applied.length} migration(s) applied.`);
    return result;
  } finally {
    try { await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]); } catch { /* connection closing */ }
  }
}

export function parseArgs(argv) {
  const o = { status: false, dryRun: false, baselineThrough: undefined, baselineThroughVersion: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--status") o.status = true;
    else if (a === "--dry-run") o.dryRun = true;
    else if (a === "--baseline-through") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) throw new Error("--baseline-through needs a whole number such as 10");
      o.baselineThrough = n;
    } else if (a === "--baseline-through-version") {
      const v = argv[++i];
      if (!/^\d{14}$/.test(v ?? "")) throw new Error("--baseline-through-version needs a 14-digit version such as 20261217000060");
      o.baselineThroughVersion = v;
    } else throw new Error(`Unknown option ${a}`);
  }
  return o;
}

export function sslOptionFor(url, env) {
  if (env.DATABASE_SSL === "disable") return false;
  const host = new URL(url).hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
  if (env.DATABASE_SSL_CA) return { ca: readFileSync(env.DATABASE_SSL_CA, "utf8"), rejectUnauthorized: true };
  return { rejectUnauthorized: false }; // encrypted, but the server certificate is not verified: set DATABASE_SSL_CA to verify it
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const envPath = join(process.cwd(), ".env.local");
  if (existsSync(envPath)) for (const [k, v] of Object.entries(parseEnvFile(readFileSync(envPath, "utf8")))) if (process.env[k] === undefined) process.env[k] = v;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (put it in .env.local). Use the direct connection string from Supabase → Project Settings → Database.");
  let target;
  try { const u = new URL(url); target = `${u.hostname}:${u.port || "5432"}`; if (u.port === "6543") console.warn("Warning: port 6543 is the transaction pooler; use 5432 (direct or session pooler) for migrations."); }
  catch { throw new Error("DATABASE_URL is not a valid connection string."); }
  if (!process.env.DATABASE_SSL_CA && process.env.DATABASE_SSL !== "disable" && !/localhost|127\.0\.0\.1/.test(target)) console.warn("Note: TLS is on but the server certificate is not verified. Set DATABASE_SSL_CA=<path to CA pem> to verify it.");

  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: url, ssl: sslOptionFor(url, process.env) });
  await c.connect();
  console.log(`Connected to ${target}`);
  const client = { query: (s, p) => c.query(s, p), exec: (s) => c.query(s) };
  try {
    const r = await applyMigrations(client, { dir: join(process.cwd(), "supabase", "migrations"), baselineThrough: args.baselineThrough, baselineThroughVersion: args.baselineThroughVersion, dryRun: args.dryRun || args.status, log: (m) => console.log(m) });
    if (args.status || args.dryRun) console.log(`${r.pending.length} pending${r.pending.length ? ": " + r.pending.join(", ") : ""}`);
  } finally { await c.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
