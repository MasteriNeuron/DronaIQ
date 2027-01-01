/**
 * Shared harness for the HTTP-level security tests (second-pass verification).
 *
 * What is REAL in a test that uses this: the Next.js route handler, tenantRoute, requireTenantPermission (same-origin check, membership read, role and designation
 * rules, extra roles and temporary grants, suspension check, plugin entitlement check, second-factor rule), the module services, every SQL function and every row
 * of a populated PGlite database (PostgreSQL 15-compatible engine, run in-process).
 * What is REPLACED: (1) the Supabase client object, by a thin adapter that runs `.rpc()` and simple `.from().select().eq()` reads against the same database as the
 * service role, exactly as the real client would; (2) `getAuthenticatedUser` and `getAssuranceLevel`, because a real sign-in needs the hosted auth service: the test
 * says WHICH synthetic user is signed in, and nothing else about authorisation is decided by the test.
 * Callers add `vi.mock` lines (they must live in the test file so that they are hoisted) that delegate to the factories below.
 */
import type { PGlite } from "@electric-sql/pglite";
import { as } from "./harness";
import { pgliteRpc } from "./rpcAdapter";

type Filter = { sql: (n: number) => string; val?: unknown };
const state: { db: PGlite | null; user: string | null; aal: "aal1" | "aal2" } = { db: null, user: null, aal: "aal1" };

export const setHttpDb = (db: PGlite) => { state.db = db; };
export const signInAs = (userId: string | null, aal: "aal1" | "aal2" = "aal1") => { state.user = userId; state.aal = aal; };

/** PostgREST's many-to-one inner embed, `parents!inner(a, b)`, read through the row's `parent_id` within the same school. No other embed form is supported. */
const embedded = (table: string, cols: string) => cols.replace(/(\w+)!inner\(([^()]*)\)/g, (_m, rel: string, list: string) =>
  `(select jsonb_build_object(${list.split(",").map((c) => `'${c.trim()}', r.${c.trim()}`).join(", ")}) from public.${rel} r where r.id = ${table}.${rel.replace(/s$/, "")}_id and r.tenant_id = ${table}.tenant_id) as ${rel}`);

class Builder implements PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> {
  private cols = "*"; private filters: Filter[] = []; private lim: number | null = null; private ord: string | null = null; private mode: "many" | "maybe" | "single" = "many";
  private off = 0; private conflict = "";
  constructor(private table: string) {}
  private op: "select" | "insert" | "update" = "select"; private payload: Record<string, unknown> = {}; private returning = false;
  select(c = "*") { this.cols = c; if (this.op !== "select") this.returning = true; return this; }
  insert(row: Record<string, unknown>) { this.op = "insert"; this.payload = row; return this; }
  update(row: Record<string, unknown>) { this.op = "update"; this.payload = row; return this; }
  eq(col: string, v: unknown) { this.filters.push({ sql: (n) => `${col} = $${n}`, val: v }); return this; }
  neq(col: string, v: unknown) { this.filters.push({ sql: (n) => `${col} <> $${n}`, val: v }); return this; }
  in(col: string, vs: unknown[]) { this.filters.push({ sql: (n) => `${col} = any($${n})`, val: vs }); return this; }
  is(col: string, v: null | boolean) { this.filters.push({ sql: () => `${col} is ${v === null ? "null" : v ? "true" : "false"}` }); return this; }
  not(col: string, op: string, v: unknown) { if (op === "is" && v === null) this.filters.push({ sql: () => `${col} is not null` }); else if (op === "in" && typeof v === "string") this.filters.push({ sql: (n) => `${col} <> all($${n})`, val: v.replace(/^\(|\)$/g, "").split(",").map((x) => x.trim().replace(/^"|"$/g, "")) }); else throw new Error(`unsupported not(${op})`); return this; }
  order(col: string, o: { ascending?: boolean } = {}) { this.ord = `${col} ${o.ascending === false ? "desc" : "asc"}`; return this; }
  limit(n: number) { this.lim = n; return this; }
  range(from: number, to: number) { this.off = from; this.lim = to - from + 1; return this; }
  upsert(row: Record<string, unknown>, o: { onConflict: string }) { this.op = "insert"; this.payload = row; this.conflict = o.onConflict; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }
  single() { this.mode = "single"; return this; }
  then<R1 = unknown, R2 = never>(ok?: ((v: { data: unknown; error: { message: string; code?: string } | null }) => R1 | PromiseLike<R1>) | null, bad?: ((e: unknown) => R2 | PromiseLike<R2>) | null) {
    return this.run().then(ok, bad);
  }
  private async run() {
    const params: unknown[] = []; const where: string[] = [];
    const val = (v: unknown) => (v !== null && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v);
    let write = "";
    if (this.op === "insert") {
      const keys = Object.keys(this.payload); keys.forEach((k) => params.push(val(this.payload[k])));
      write = `insert into public.${this.table} (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})`;
      if (this.conflict) write += ` on conflict (${this.conflict}) do update set ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}`;
    } else if (this.op === "update") {
      const keys = Object.keys(this.payload); keys.forEach((k) => params.push(val(this.payload[k])));
      write = `update public.${this.table} set ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")}`;
    }
    for (const f of this.filters) { if (f.val !== undefined) params.push(f.val); where.push(f.sql(params.length)); }
    const whereSql = where.length ? ` where ${where.join(" and ")}` : "";
    const sql = write
      ? `${write}${whereSql}${this.returning ? ` returning ${this.cols}` : ""}`
      : `select ${embedded(this.table, this.cols)} from public.${this.table}${whereSql}${this.ord ? ` order by ${this.ord}` : ""}${this.lim ? ` limit ${this.lim}` : ""}${this.off ? ` offset ${this.off}` : ""}`;
    try {
      const res = await as(state.db!, { role: "service_role" }, () => state.db!.query(sql, params));
      const rows = res.rows as unknown[];
      if (this.mode === "many") return { data: rows, error: null };
      if (this.mode === "single" && rows.length !== 1) return { data: null, error: { message: "not exactly one row", code: "PGRST116" } };
      return { data: rows[0] ?? null, error: null };
    } catch (e) { return { data: null, error: { message: (e as Error).message, code: (e as { code?: string }).code } }; }
  }
}

/** Factory for `vi.mock("@/lib/supabase/admin", ...)`. */
export const adminClientMock = () => ({
  createAdminClient: () => ({ rpc: (fn: string, args?: Record<string, unknown>) => pgliteRpc(state.db!).rpc(fn, args), from: (t: string) => new Builder(t) }),
});
/** Factory for `vi.mock("@/lib/auth/session", ...)`. */
export const sessionMock = () => ({
  getAuthenticatedUser: async () => (state.user ? { id: state.user } : null),
  getAssuranceLevel: async () => ({ current: state.aal, next: state.aal }),
  requireUser: async () => ({ id: state.user }),
});

export type Who = { user: string | null; tenant?: string; aal?: "aal1" | "aal2" };
const base = { origin: "http://localhost", host: "localhost" };
/** Builds a request; the signed-in user is set when the request is made so that a test can interleave users. */
export function httpReq(method: string, path: string, who: Who, body?: unknown, extra: Record<string, string> = {}) {
  signInAs(who.user, who.aal ?? "aal1");
  const headers: Record<string, string> = { ...base, ...(who.tenant ? { "x-tenant-id": who.tenant } : {}), ...extra };
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
export const ctxId = (id: string) => ({ params: Promise.resolve({ id }) });
export type Handler = (req: Request, next?: { params: Promise<never> }) => Promise<Response>;
/** Calls a route handler and returns status, parsed body and raw text. */
export async function hit(handler: (req: Request, ...a: never[]) => Promise<Response>, req: Request, next?: unknown) {
  const res = await (handler as unknown as (r: Request, n?: unknown) => Promise<Response>)(req, next);
  const text = await res.text(); let json: unknown = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, text, json: json as Record<string, any> | null, headers: res.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Turns every plugin on for the given schools (the plugin check itself stays real: a school with no rows is refused). */
export async function seedEntitlements(db: PGlite, tenants: string[]) {
  for (const t of tenants) await db.exec(`insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) select '${t}', key, true from public.plugin_catalog on conflict do nothing`);
}
