import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;
type Pred = (r: Row) => boolean;
const likeRe = (p: string, ci: boolean) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, ci ? "i" : "");

/**
 * A tiny in-memory stand-in for the Supabase client: enough of select/insert/update/upsert/delete and the common filters to run
 * service code in unit tests. `unique` lists column sets that must stay unique per table (violations return code 23505).
 */
export const DEFAULTS: Record<string, Row> = {
  campus_credentials: { status: "active" }, alumni_profiles: { status: "pending", directory_consent: false, willing_to_mentor: false },
  lost_found_items: { status: "open" }, lost_found_claims: { status: "pending" }, feedback_tickets: { status: "open", priority: "normal" },
};
export function fakeDb(seed: Record<string, Row[]> = {}, unique: Record<string, string[][]> = {}) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  const t = (n: string) => (tables[n] ??= []);

  function builder(table: string) {
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: Row | Row[] | undefined;
    let onConflict: string | undefined;
    const preds: Pred[] = [];
    const order: [string, boolean][] = [];
    let lim: number | undefined, from = 0, headCount = false, wantCount = false, single: "one" | "maybe" | null = null, selected = false;

    const run = (): { data: unknown; error: { code: string; message: string } | null; count?: number } => {
      const matches = () => t(table).filter((r) => preds.every((p) => p(r)));
      if (op === "insert" || op === "upsert") {
        const out: Row[] = [];
        for (const raw of Array.isArray(payload) ? payload : [payload!]) {
          const row: Row = { id: randomUUID(), created_at: new Date().toISOString(), ...(DEFAULTS[table] ?? {}), ...raw };
          if (op === "upsert" && onConflict) {
            const ex = t(table).find((r) => r[onConflict!] === row[onConflict!]);
            if (ex) { Object.assign(ex, raw); out.push(ex); continue; }
          }
          for (const cols of unique[table] ?? []) if (t(table).some((r) => cols.every((c) => r[c] === row[c] && row[c] !== undefined))) return { data: null, error: { code: "23505", message: "duplicate" } };
          t(table).push(row); out.push(row);
        }
        return { data: out, error: null };
      }
      if (op === "update") { const m = matches(); m.forEach((r) => Object.assign(r, payload)); return { data: m, error: null }; }
      if (op === "delete") { const m = matches(); tables[table] = t(table).filter((r) => !m.includes(r)); return { data: m, error: null }; }
      let rows = matches();
      for (const [c, asc] of [...order].reverse()) rows = [...rows].sort((a, b) => (String(a[c] ?? "") < String(b[c] ?? "") ? (asc ? -1 : 1) : String(a[c] ?? "") > String(b[c] ?? "") ? (asc ? 1 : -1) : 0));
      const total = rows.length;
      rows = rows.slice(from, lim === undefined ? undefined : from + lim);
      return { data: headCount ? null : rows, error: null, ...(wantCount ? { count: total } : {}) };
    };
    const finish = () => {
      const r = run();
      if (single && r.error === null) {
        const arr = (r.data as Row[]) ?? [];
        if (single === "one" && arr.length !== 1) return { data: null, error: { code: "PGRST116", message: "no row" } };
        return { data: arr[0] ?? null, error: null };
      }
      return r;
    };
    const b: Record<string, unknown> = {
      select(_c?: string, o?: { count?: string; head?: boolean }) { if (op === "select") selected = true; wantCount = !!o?.count; headCount = !!o?.head; return b; },
      insert(p: Row | Row[]) { op = "insert"; payload = p; return b; },
      upsert(p: Row, o?: { onConflict?: string }) { op = "upsert"; payload = p; onConflict = o?.onConflict; return b; },
      update(p: Row) { op = "update"; payload = p; return b; },
      delete() { op = "delete"; return b; },
      eq(c: string, v: unknown) { preds.push((r) => r[c] === v); return b; },
      neq(c: string, v: unknown) { preds.push((r) => r[c] !== v); return b; },
      in(c: string, v: unknown[]) { preds.push((r) => v.includes(r[c])); return b; },
      lt(c: string, v: string) { preds.push((r) => String(r[c]) < v); return b; },
      gte(c: string, v: string) { preds.push((r) => String(r[c]) >= v); return b; },
      like(c: string, p: string) { preds.push((r) => likeRe(p, false).test(String(r[c] ?? ""))); return b; },
      ilike(c: string, p: string) { preds.push((r) => likeRe(p, true).test(String(r[c] ?? ""))); return b; },
      or() { return b; }, // not modelled: tests that depend on `or` filter in code
      order(c: string, o?: { ascending?: boolean }) { order.push([c, o?.ascending !== false]); return b; },
      limit(n: number) { lim = n; return b; },
      range(a: number, z: number) { from = a; lim = z - a + 1; return b; },
      maybeSingle() { single = "maybe"; return b; },
      single() { single = "one"; return b; },
      then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) { return Promise.resolve(finish()).then(res, rej); },
    };
    void selected;
    return b;
  }
  /**
   * The family access rule lives in the database (public.family_student_ids_v1 / family_authorize_v1). This stand-in applies the same rule
   * WITHOUT Module 4: a student sees themself, a guardian sees the children linked to their guardian record. Real behaviour is tested on PostgreSQL.
   */
  const familyIds = (tenant: unknown, user: unknown): string[] => {
    const own = t("students").filter((s) => s.tenant_id === tenant && s.user_id === user).map((s) => s.id as string);
    const gids = t("guardians").filter((g) => g.tenant_id === tenant && g.user_id === user).map((g) => g.id);
    const kids = t("student_guardians").filter((l) => l.tenant_id === tenant && gids.includes(l.guardian_id)).map((l) => l.student_id as string);
    return [...new Set([...own, ...kids])];
  };
  const rpc = async (fn: string, a: Record<string, unknown> = {}) => {
    if (fn === "family_student_ids_v1") return { data: familyIds(a.p_tenant_id, a.p_actor_id), error: null };
    if (fn === "family_authorize_v1") return { data: { allowed: familyIds(a.p_tenant_id, a.p_actor_id).includes(a.p_student_id as string) }, error: null };
    // Module 20: nobody is blocked in unit tests unless a test seeds `teacher_blocked` student ids
    if (fn === "teacher_blocked_students_v1") return { data: ((t("teacher_blocked")[0]?.ids as string[] | undefined) ?? []).filter((x) => ((a.p_student_ids as string[]) ?? []).includes(x)), error: null };
    // S13 stand-ins for the campus rules that live in the database (school-wide caller, no campus filtering): real behaviour is tested on PostgreSQL in platform-http-student-remaining.test.ts
    if (fn === "sis_student_in_scope_v1") return { data: t("students").some((s) => s.tenant_id === a.p_tenant_id && s.id === a.p_student_id), error: null };
    if (fn === "sis_students_in_scope_v1") { const have = new Set(t("students").filter((s) => s.tenant_id === a.p_tenant_id).map((s) => s.id as string)); return { data: ((a.p_student_ids as string[]) ?? []).filter((x) => have.has(x)), error: null }; }
    if (fn === "sis_guardian_in_scope_v1") return { data: t("guardians").some((g) => g.tenant_id === a.p_tenant_id && g.id === a.p_guardian_id), error: null };
    if (fn === "credentials_in_scope_v1") return { data: (a.p_credential_ids as string[]) ?? [], error: null };
    if (fn === "sis_campus_scope_v1") return { data: { mode: "school_wide", campus_ids: [] }, error: null };
    if (fn === "chatbot_family_wards_v1") {
      const gids = t("guardians").filter((g) => g.tenant_id === a.p_tenant_id && g.user_id === a.p_user_id).map((g) => g.id);
      const sids = new Set(t("student_guardians").filter((l) => l.tenant_id === a.p_tenant_id && gids.includes(l.guardian_id)).map((l) => l.student_id as string));
      return { data: t("students").filter((s) => sids.has(s.id as string)).map((s) => ({ id: s.id, full_name: s.full_name, admission_no: s.admission_no ?? null })), error: null };
    }
    // stand-in without the Module 4 rule; the real function is tested in platform-http-guardian-link-reads.test.ts
    if (fn === "transport_alert_links_v1") { const ids = a.p_student_ids as string[]; return { data: t("student_guardians").filter((l) => l.tenant_id === a.p_tenant_id && ids.includes(l.student_id as string) && l.receives_alerts).map((l) => ({ student_id: l.student_id, guardian_id: l.guardian_id })), error: null }; }
    return { data: null, error: { code: "42883", message: `unknown function ${fn}` } };
  };
  const db = { from: (n: string) => builder(n), rpc } as unknown as SupabaseClient;
  return { db, tables, t };
}
