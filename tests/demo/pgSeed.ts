import type { PGlite } from "@electric-sql/pglite";
import { pgliteRpc } from "../db/rpcAdapter";
import { demoId, type Row } from "@/lib/demo/nalanda";
import type { SeedAuth, SeedDb } from "@/lib/demo/runSeed";

export const q = async <T = Row>(db: PGlite, sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

/** The seeder's database seam over the in-process Postgres, so the whole seed runs against the real schema. */
export function pgSeedDb(db: PGlite): SeedDb {
  const lit = (v: unknown) => (Array.isArray(v) ? (v.every((x) => x === null || typeof x !== "object") ? `{${v.map((x) => `"${String(x).replace(/(["\\])/g, "\\$1")}"`).join(",")}}` : JSON.stringify(v)) : v !== null && typeof v === "object" ? JSON.stringify(v) : v);
  const write = async (table: string, rows: Row[], onConflict: string, update: boolean) => {
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const keys = onConflict.split(",");
    for (const r of rows) {
      const used = cols.filter((c) => r[c] !== undefined);
      const sets = used.filter((c) => !keys.includes(c)).map((c) => `${c} = excluded.${c}`);
      await db.query(`insert into public.${table} (${used.join(", ")}) values (${used.map((_, i) => `$${i + 1}`).join(", ")}) on conflict (${onConflict}) ${update && sets.length ? `do update set ${sets.join(", ")}` : "do nothing"}`, used.map((c) => lit(r[c])));
    }
  };
  const rpc = pgliteRpc(db);
  return {
    upsert: (t, rows, k) => write(t, rows, k, true), insertIgnore: (t, rows, k) => write(t, rows, k, false),
    select: async (t, m) => { const ks = Object.keys(m); return q(db, `select * from public.${t}${ks.length ? ` where ${ks.map((k, i) => `${k} = $${i + 1}`).join(" and ")}` : ""}`, ks.map((k) => m[k])); },
    rpc: rpc.rpc,
  };
}
export const pgAuth = (db: PGlite): SeedAuth => ({ async ensureUser(email) { const id = demoId(`auth:${email}`); const had = (await q(db, `select 1 from auth.users where id=$1`, [id])).length > 0; await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [id]); return { id, created: !had }; } });
