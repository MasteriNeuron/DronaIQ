import type { PGlite } from "@electric-sql/pglite";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";

/** Synthetic data for the Module 18 tests: two schools, a few staff, parents and guardians. Nothing here is real. */
export const TA = "00000000-0000-4000-8000-0000001800a1";
export const TB = "00000000-0000-4000-8000-0000001800b1";
export const U = {
  p1: "10000000-0000-4000-8000-0000001800a1", p2: "10000000-0000-4000-8000-0000001800a2", staff: "10000000-0000-4000-8000-0000001800a3", teacher: "10000000-0000-4000-8000-0000001800a4",
  parent1: "10000000-0000-4000-8000-0000001800a5", parent2: "10000000-0000-4000-8000-0000001800a6", pb: "10000000-0000-4000-8000-0000001800b1", parentB: "10000000-0000-4000-8000-0000001800b2",
};
export const G = { g1: "30000000-0000-4000-8000-0000001800a1", g2: "30000000-0000-4000-8000-0000001800a2", gB: "30000000-0000-4000-8000-0000001800b1" };
export const S = { s1: "20000000-0000-4000-8000-0000001800a1", s2: "20000000-0000-4000-8000-0000001800a2", sB: "20000000-0000-4000-8000-0000001800b1" };
export const DAY = "2026-12-19T06:30:00Z";   // 12:00 in India: outside quiet hours
export const NIGHT = "2026-12-19T17:30:00Z"; // 23:00 in India: inside quiet hours

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export const SEED_SQL = `
  insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
  insert into public.tenants (id, slug, board, name) values ('${TA}', 'm18-a', 'CBSE', 'M18 School A'), ('${TB}', 'm18-b', 'CBSE', 'M18 School B');
  insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ('${TA}', '${U.p1}', 'principal', 'active'), ('${TA}', '${U.p2}', 'principal', 'active'), ('${TA}', '${U.staff}', 'admin_staff', 'active'), ('${TA}', '${U.teacher}', 'teacher', 'active'),
    ('${TA}', '${U.parent1}', 'parent', 'active'), ('${TA}', '${U.parent2}', 'parent', 'active'), ('${TB}', '${U.pb}', 'principal', 'active'), ('${TB}', '${U.parentB}', 'parent', 'active');
  insert into public.students (id, tenant_id, admission_no, full_name, class_label, section, guardian_phone) values
    ('${S.s1}', '${TA}', 'M1', 'Synthetic One', 'Class 1', 'A', '+919800000001'), ('${S.s2}', '${TA}', 'M2', 'Synthetic Two', 'Class 1', 'A', '+919800000002'), ('${S.sB}', '${TB}', 'MB', 'Synthetic B', 'Class 2', 'B', '+919800000003');
  insert into public.guardians (id, tenant_id, user_id, full_name, phone, email) values
    ('${G.g1}', '${TA}', '${U.parent1}', 'Guardian One', '+919800000001', 'one@example.test'), ('${G.g2}', '${TA}', '${U.parent2}', 'Guardian Two', '+919800000002', 'two@example.test'),
    ('${G.gB}', '${TB}', '${U.parentB}', 'Guardian B', '+919800000003', 'b@example.test');
  insert into public.student_guardians (tenant_id, student_id, guardian_id) values ('${TA}', '${S.s1}', '${G.g1}'), ('${TA}', '${S.s2}', '${G.g2}'), ('${TB}', '${S.sB}', '${G.gB}');
`;

/** Same helpers for any executor: PGlite or a real PostgreSQL connection. */
export interface Exec { q<T = Row>(sql: string, p?: unknown[]): Promise<T[]> }

export function commsKit(rpc: Rpc, x: Exec) {
  let n = 0;
  const key = (p = "k") => `${p}-${++n}-${Math.random().toString(36).slice(2, 7)}`;
  const R = <T = Row>(fn: string, args: Record<string, unknown>) => call<T>(rpc, fn, args);
  const code = async (fn: string, args: Record<string, unknown>) => { try { await call(rpc, fn, args); } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error(`${fn} unexpectedly succeeded`); };
  const row = async (id: string) => (await x.q(`select * from public.comms_outbox where id = $1`, [id]))[0]!;
  async function template(k: string, channel: string, category: string, body: string, vars: string[], opts: { locale?: string; subject?: string | null; approve?: boolean } = {}) {
    const t = await R("comms_tpl_version_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_key: k, p_channel: channel, p_locale: opts.locale ?? "en", p_category: category, p_subject: opts.subject ?? null, p_body: body, p_variable_keys: vars });
    if (opts.approve !== false) await R("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: t.id });
    return t.id as string;
  }
  const enqueue = (o: Partial<{ channel: string; category: string; kind: string; id: string; contact: string | null; tpl: string; locale: string; payload: object; dedupe: string; now: string; emergency: string | null }> = {}) =>
    R("comms_outbox_enqueue_v1", { p_tenant_id: TA, p_channel: o.channel ?? "in_app", p_category: o.category ?? "service", p_recipient_kind: o.kind ?? "guardian", p_recipient_id: o.id ?? G.g1, p_contact_point_id: o.contact ?? null,
      p_template_key: o.tpl ?? "notice", p_locale: o.locale ?? "en", p_payload: o.payload ?? { name: "Asha" }, p_dedupe_key: o.dedupe ?? key("d"), p_source_type: "test", p_source_event_id: null, p_emergency_id: o.emergency ?? null, p_now: o.now ?? DAY });
  const claim = (limit = 25, now = DAY, channels: string[] | null = null) => R<Row[]>("comms_outbox_claim_v1", { p_limit: limit, p_lease_seconds: 120, p_channels: channels, p_now: now });
  async function verifiedContact(owner: string, channel: string, value: string, kind = "guardian") {
    const c = await R("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_owner_kind: kind, p_owner_id: owner, p_channel: channel, p_value: value });
    await x.q(`update public.comms_contact_points set status = 'verified', verified_at = now() where id = $1`, [c.id]);
    return c.id as string;
  }
  return { key, R, code, row, template, enqueue, claim, verifiedContact };
}

export async function commsDb() {
  const db: PGlite = await createDb();
  await db.exec(SEED_SQL);
  const rpc = pgliteRpc(db);
  const x: Exec = { q: async <T = Row>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows };
  return { db, rpc, x, ...commsKit(rpc, x) };
}
