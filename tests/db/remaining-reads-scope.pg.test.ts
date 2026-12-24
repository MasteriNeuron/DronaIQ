import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { BOOTSTRAP } from "./harness";
import { COMMS_PG_URL, pgEnabled } from "./pgReal";

/**
 * S13 remaining student reads, on a real PostgreSQL server (disposable, local only): the new scope functions exist after a clean build of every migration, only the server
 * (service_role) may run them, and an actor with no membership gets nothing (fails closed). Behaviour with real campuses is covered over HTTP in platform-http-remaining-reads.test.ts.
 */
const MIG = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(MIG).filter((n) => n.endsWith(".sql")).sort();
const urlFor = (db: string) => { const u = new URL(COMMS_PG_URL!); u.pathname = `/${db}`; return u.toString(); };
let name = "";
afterAll(async () => {
  if (!pgEnabled || !name) return;
  const a = new pg.Client({ connectionString: urlFor("postgres") }); await a.connect(); await a.query(`drop database if exists ${name} with (force)`); await a.end();
});

describe.skipIf(!pgEnabled)("remaining student-read scope functions (real PostgreSQL)", () => {
  it("are server-only and fail closed for a stranger", async () => {
    name = `rr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const a = new pg.Client({ connectionString: urlFor("postgres") }); await a.connect(); await a.query(`create database ${name}`); await a.end();
    const boot = BOOTSTRAP.replace(/create role (\w+) nologin( bypassrls)?;/g, (_m, r, b) => `do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin${b ?? ""}; end if; end $$;`);
    const c = new pg.Client({ connectionString: urlFor(name) }); await c.connect(); await c.query(boot);
    for (const f of files) { try { await c.query(readFileSync(join(MIG, f), "utf8")); } catch (e) { throw new Error(`${f}: ${(e as Error).message}`); } }
    const fns = ["sis_students_in_scope_v1(uuid, uuid, uuid[])", "sis_campus_scope_v1(uuid, uuid)", "credentials_in_scope_v1(uuid, uuid, uuid[])", "chatbot_family_wards_v1(uuid, uuid)", "library_no_dues_v1(uuid, uuid, uuid)"];
    for (const fn of fns) {
      const r = (await c.query(`select has_function_privilege('anon', 'public.${fn}', 'execute') a, has_function_privilege('authenticated', 'public.${fn}', 'execute') u, has_function_privilege('service_role', 'public.${fn}', 'execute') s`)).rows[0];
      expect({ fn, anon: r.a, authenticated: r.u, service: r.s }).toEqual({ fn, anon: false, authenticated: false, service: true });
    }
    const z = "00000000-0000-4000-8000-000000000001";
    expect((await c.query(`select public.sis_students_in_scope_v1('${z}', '${z}', array['${z}']::uuid[]) r`)).rows[0].r).toEqual([]);
    expect((await c.query(`select public.sis_campus_scope_v1('${z}', '${z}') r`)).rows[0].r.mode).toBe("none");
    expect((await c.query(`select public.credentials_in_scope_v1('${z}', '${z}', array['${z}']::uuid[]) r`)).rows[0].r).toEqual([]);
    expect((await c.query(`select public.chatbot_family_wards_v1('${z}', '${z}') r`)).rows[0].r).toEqual([]);
    await c.end();
  }, 600_000);
});
