import type { PGlite } from "@electric-sql/pglite";
import type { Rpc } from "@/lib/db/rpc";
import { as } from "./harness";

const SET_SCALARS = new Set(["pulse_active_tenants", "tenants_with_plugin"]);
export const JSON_ARGS = new Set(["p_lines", "p_punches", "p_errors", "p_decisions", "p_attachments", "p_suggestions", "p_edits", "p_matches", "p_exceptions", "p_accounts", "p_rules", "p_journal", "p_anomalies", "p_items", "p_result", "p_upserts", "p_detections", "p_data", "p_stops", "p_hashes", "p_levels", "p_scopes", "p_grants", "p_components", "p_panel", "p_fields", "p_criteria", "p_responsibilities", "p_qualifications"]);
const pgArray = (a: unknown[]) => `{${a.map((x) => `"${String(x).replace(/(["\\])/g, "\\$1")}"`).join(",")}}`;
const norm = (v: unknown): unknown =>
  typeof v === "bigint" ? Number(v) : Array.isArray(v) ? v.map(norm) : v && typeof v === "object" && !(v instanceof Date) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)])) : v;

/** Runs an RPC exactly as the app would: as service_role, through the real SQL function, returning Supabase-shaped results. */
export function pgliteRpc(db: PGlite): Rpc {
  return {
    async rpc(fn, args = {}) {
      const keys = Object.keys(args);
      const params = keys.map((k) => { const v = args[k]; return Array.isArray(v) && !JSON_ARGS.has(k) ? pgArray(v) : v && typeof v === "object" ? JSON.stringify(v) : v; });
      const sql = `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
      try {
        const res = await as(db, { role: "service_role" }, () => db.query(sql, params));
        const rows = norm(res.rows) as Record<string, unknown>[];
        if (res.fields.length === 1 && res.fields[0]!.name === fn) {
          return { data: SET_SCALARS.has(fn) ? rows.map((r) => r[fn]) : (rows[0]?.[fn] ?? null), error: null };
        }
        return { data: rows, error: null };
      } catch (e) {
        const err = e as { code?: string; message: string };
        return { data: null, error: { code: err.code, message: err.message } };
      }
    },
  };
}
