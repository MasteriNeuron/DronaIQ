import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pgliteRpc } from "../db/rpcAdapter";

type Where = [string, "eq" | "in" | "isnull", unknown];

/** Just enough of the Supabase query builder (select, update, eq, in, is null, order, limit, maybeSingle) over the in-process Postgres. */
class Query implements PromiseLike<{ data: unknown; error: { message: string } | null }> {
  private cols = "*"; private wheres: Where[] = []; private orderBy = ""; private lim = ""; private patch: Record<string, unknown> | null = null; private one = false;
  constructor(private db: PGlite, private table: string) {}
  select(cols = "*") { this.cols = cols; return this; }
  update(patch: Record<string, unknown>) { this.patch = patch; return this; }
  eq(k: string, v: unknown) { this.wheres.push([k, "eq", v]); return this; }
  in(k: string, v: unknown[]) { this.wheres.push([k, "in", v]); return this; }
  is(k: string) { this.wheres.push([k, "isnull", null]); return this; }
  order(k: string, o?: { ascending?: boolean }) { this.orderBy = ` order by ${k} ${o?.ascending === false ? "desc" : "asc"}`; return this; }
  limit(n: number) { this.lim = ` limit ${n}`; return this; }
  maybeSingle() { this.one = true; return this; }
  private async run() {
    const params: unknown[] = []; const push = (v: unknown) => { params.push(v); return `$${params.length}`; };
    const w = this.wheres.map(([k, op, v]) => (op === "eq" ? `${k} = ${push(v)}` : op === "isnull" ? `${k} is null` : `${k} = any(${push(`{${(v as unknown[]).map((x) => `"${String(x)}"`).join(",")}}`)})`)).join(" and ");
    const where = w ? ` where ${w}` : "";
    let sql: string;
    if (this.patch) {
      const sets = Object.entries(this.patch).map(([k, v]) => `${k} = ${push(v)}`).join(", ");
      sql = `update public.${this.table} set ${sets}${where} returning ${this.cols === "*" ? "id" : this.cols}`;
    } else sql = `select ${this.cols} from public.${this.table}${where}${this.orderBy}${this.lim}`;
    try {
      const rows = (await this.db.query(sql, params)).rows;
      return { data: this.one ? (rows[0] ?? null) : rows, error: null };
    } catch (e) { return { data: null, error: { message: (e as Error).message } }; }
  }
  then<R1 = { data: unknown; error: { message: string } | null }, R2 = never>(ok?: ((v: { data: unknown; error: { message: string } | null }) => R1 | PromiseLike<R1>) | null, bad?: ((r: unknown) => R2 | PromiseLike<R2>) | null) { return this.run().then(ok, bad); }
}

export function pgSupabase(db: PGlite): SupabaseClient {
  const rpc = pgliteRpc(db);
  return { from: (t: string) => new Query(db, t), rpc: (fn: string, a?: Record<string, unknown>) => rpc.rpc(fn, a) } as unknown as SupabaseClient;
}
