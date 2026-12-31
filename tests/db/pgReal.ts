import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { BOOTSTRAP } from "./harness";

/**
 * Real multi-connection PostgreSQL support for the Module 18, 25 and 17 concurrency tests (shared).
 * Enabled only when COMMS_PG_URL, DOCS_PG_URL, INT_PG_URL or LIB_PG_URL (any one) names a LOCAL, disposable server (localhost / 127.0.0.1). Each run creates and drops its own database.
 * The role bootstrap mirrors tests/db/harness.ts; roles are cluster-wide so they are created idempotently.
 */
export const COMMS_PG_URL = process.env.COMMS_PG_URL ?? process.env.DOCS_PG_URL ?? process.env.INT_PG_URL ?? process.env.LIB_PG_URL ?? process.env.FAM_PG_URL ?? process.env.M9_PG_URL ?? process.env.REC_PG_URL;
export const DOCS_PG_URL = COMMS_PG_URL;
export const pgEnabled = !!COMMS_PG_URL && /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(COMMS_PG_URL);
const MIG = process.env.M26_MIG_DIR ?? join(process.cwd(), "supabase", "migrations"); // M26_MIG_DIR: replay a different migration set (e.g. with Module 24 installed)

const urlFor = (db: string) => { const u = new URL(COMMS_PG_URL!); u.pathname = `/${db}`; return u.toString(); };

/**
 * Drops a throwaway test database once its connections have gone. `end()` returns before the server process has exited,
 * and dropping WITH (FORCE) in that gap terminates it, which surfaces as an unhandled 57P01 after the tests pass.
 */
export async function dropWhenIdle(admin: InstanceType<typeof pg.Client>, name: string) {
  for (let i = 0; i < 100; i++) {
    const { rows } = await admin.query("select count(*)::int n from pg_stat_activity where datname = $1", [name]);
    if (rows[0].n === 0) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  await admin.query(`drop database if exists ${name} with (force)`);
}

export async function createRealDb() {
  const name = `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const admin = new pg.Client({ connectionString: urlFor("postgres") });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  const boot = BOOTSTRAP.replace(/create role (\w+) nologin( bypassrls)?;/g, (_m, r, b) => `do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin${b ?? ""}; end if; end $$;`);
  const c = new pg.Client({ connectionString: urlFor(name) });
  await c.connect();
  await c.query(boot);
  for (const f of readdirSync(MIG).filter((n) => n.endsWith(".sql")).sort()) await c.query(readFileSync(join(MIG, f), "utf8"));
  await c.end();
  const clients: InstanceType<typeof pg.Client>[] = [];
  return {
    name,
    /** A new, separate server connection (its own backend process). */
    async conn() { const k = new pg.Client({ connectionString: urlFor(name) }); await k.connect(); clients.push(k); return k; },
    async drop() {
      await Promise.all(clients.map((k) => k.end().catch(() => undefined)));
      const a = new pg.Client({ connectionString: urlFor("postgres") }); await a.connect();
      await dropWhenIdle(a, name); await a.end();
    },
  };
}
