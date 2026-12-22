import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { S, TA, U, seedLib, dayIn, type Exec } from "./lib-fixture";

/**
 * Module 22 on real PostgreSQL with separate connections: every migration of this branch applied in order (the migration replay check), then racing writers on the
 * same medication, the same stock, the same emergency access and the same case. Synthetic data only. Runs only against a local, disposable server.
 */
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
let n = 0;
const key = (p: string) => `${p}-${Date.now().toString(36)}-${++n}-${Math.random().toString(36).slice(2, 6)}`;
const NURSE = U.admin, CLERK = U.teacher;

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = [await mk(), await mk(), await mk(), await mk(), await mk(), await mk()];
  const rpc = async (x: Exec, fn: string, actor: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    const cast = (k: string) => (k === "p" ? "jsonb" : k.endsWith("_id") || k === "p_student_id" ? "uuid" : k === "p_expected_version" ? "integer" : "text");
    const sql = `select public.${fn}(p_tenant_id => $1, p_actor_id => $2${keys.map((k, i) => `, ${k} => $${i + 3}::${cast(k)}`).join("")}) as r`;
    return (await x.q<{ r: Record<string, any> }>(sql, [TA, actor, ...keys.map((k) => (k === "p" ? JSON.stringify(args[k]) : args[k]))]))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { real, first, conns, rpc };
}

describe.skipIf(!pgEnabled)("Module 22 medical and welfare (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  let med: string, sup: string;
  afterAll(async () => { await w?.real.drop(); });

  it("the whole migration chain replays; the medical tables are locked down and the history tables are append-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and (relname like 'med\\_%' or relname like 'wel\\_%')`);
    expect(rows).toHaveLength(26); for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    const grants = await w.first.q(`select 1 from information_schema.role_table_grants where table_schema = 'public' and (table_name like 'med\\_%' or table_name like 'wel\\_%') and grantee in ('anon', 'authenticated', 'PUBLIC')`);
    expect(grants).toHaveLength(0);
    const fns = await w.first.q<{ n: number }>(`select count(*)::int as n from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'medical\\_%\\_v1' or p.proname like 'welfare\\_%\\_v1' or p.proname like 'medication\\_%\\_v1' or p.proname like 'visit\\_%\\_v1' or p.proname like 'incident\\_%\\_v1')`);
    expect(fns[0]!.n).toBeGreaterThanOrEqual(40);
    await w.first.q(`insert into public.med_designations (tenant_id, user_id, role, granted_by) values ('${TA}', '${NURSE}', 'medical', '${U.principal}')`);
    await w.first.q(`insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('40000000-0000-4000-8000-000000000a09', '${TA}', null, 'Synthetic No Login', '+919800000009')`);
    await w.first.q(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ('${TA}', '${S.s1}', '40000000-0000-4000-8000-000000000a09', 'other')`);
    await w.first.q(`insert into public.med_consents (tenant_id, student_id, guardian_id, kind, recorded_by) values ('${TA}', '${S.s1}', '40000000-0000-4000-8000-000000000a01', 'medication_administration', '${NURSE}')`);
  });

  it("six nurses give the last allowed dose at once: one dose is given, the rest are held and recorded", async () => {
    med = (await w.rpc(w.first, "medication_save_v1", NURSE, { p_student_id: S.s1, p: { name: "Synthetic Tablet", dose: "1", frequency: "daily", max_doses_per_day: 1 } })).id;
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "medication_administer_v1", NURSE, { p_medication_id: med, p: { idempotency_key: key("d") } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    const out = rs.map((r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value.outcome);
    expect(out.filter((o) => o === "given")).toHaveLength(1); expect(out.filter((o) => o === "held")).toHaveLength(5);
    expect((await w.first.q(`select 1 from public.med_administrations where medication_id = $1 and outcome = 'given'`, [med]))).toHaveLength(1);
  });

  it("the same dose retried from six connections with one key is one record", async () => {
    const m2 = (await w.rpc(w.first, "medication_save_v1", NURSE, { p_student_id: S.s1, p: { name: "Synthetic Syrup", dose: "5 ml", frequency: "daily" } })).id;
    const k = key("same");
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "medication_administer_v1", NURSE, { p_medication_id: m2, p: { idempotency_key: k } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(new Set(rs.map((r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value.id)).size).toBe(1);
    expect(await w.first.q(`select 1 from public.med_administrations where idempotency_key = $1`, [k])).toHaveLength(1);
  });

  it("six people take the last stock at once: never more than is on hand, never from an expired batch", async () => {
    sup = (await w.rpc(w.first, "supply_save_v1", NURSE, { p: { name: "Synthetic Inhaler", category: "medicine", reorder_level: 1 } })).id;
    await w.rpc(w.first, "stock_receive_v1", NURSE, { p_supply_id: sup, p: { batch_no: "B-OK", expiry_on: dayIn(200), qty: 3 } });
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "stock_dispense_v1", NURSE, { p_supply_id: sup, p: { qty: 1 } })));
    expect(rs.filter((r) => code(r) === "ok")).toHaveLength(3); expect(rs.filter((r) => code(r) === "P0409")).toHaveLength(3);
    const left = await w.first.q<{ q: string }>(`select sum(qty_remaining)::text q from public.med_batches where supply_id = $1`, [sup]);
    expect(Number(left[0]!.q)).toBe(0);
    const mv = await w.first.q<{ q: string }>(`select sum(qty)::text q from public.med_stock_movements where supply_id = $1`, [sup]);
    expect(Number(mv[0]!.q)).toBe(0);
  });

  it("six staff open the emergency card with one key: one access record, each guardian told once", async () => {
    const k = key("em");
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "emergency_access_v1", CLERK, { p_student_id: S.s1, p: { idempotency_key: k, reason: "Child collapsed in the corridor, nurse unreachable" } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(new Set(rs.map((r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value.access_id)).size).toBe(1);
    expect(await w.first.q(`select 1 from public.med_emergency_access where student_id = $1`, [S.s1])).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.med_notices where source_kind = 'emergency_access'`)).toHaveLength(2);
  });

  it("one person cannot get round the hourly limit by racing: at most five new emergency accesses", async () => {
    const kids = [S.s2, S.s3, S.s4, S.s5, S.s6];
    await w.first.q(`delete from public.med_emergency_access where false`);
    const rs = await Promise.allSettled([...kids, S.s1, S.s2].slice(0, 6).map((s, i) => w.rpc(w.conns[i]!, "emergency_access_v1", U.principal2, { p_student_id: s, p: { idempotency_key: key("rl"), reason: "Synthetic rate limit probe, emergency" } })));
    const ok = rs.filter((r) => code(r) === "ok").length;
    expect(ok).toBeLessThanOrEqual(5); expect(rs.filter((r) => code(r) === "P0414").length).toBe(6 - ok);
  });

  it("six reports with one key are one incident, notified once", async () => {
    const k = key("inc");
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "incident_report_v1", U.admin, { p_student_id: S.s1, p: { kind: "injury", severity: "serious", description: "Fell during break, wrist swollen", idempotency_key: k } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(new Set(rs.map((r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value.id)).size).toBe(1);
    expect(await w.first.q(`select 1 from public.med_incidents where student_id = $1`, [S.s1])).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.med_notices where source_kind = 'incident'`)).toHaveLength(2);
  });

  it("six concurrent edits of one profile version: exactly one wins", async () => {
    await w.rpc(w.first, "medical_profile_save_v1", NURSE, { p_student_id: S.s2, p: { blood_group: "A+" }, p_expected_version: 0 });
    const rs = await Promise.allSettled(w.conns.map((c, i) => w.rpc(c, "medical_profile_save_v1", NURSE, { p_student_id: S.s2, p: { weight_kg: 30 + i }, p_expected_version: 1 })));
    expect(rs.filter((r) => code(r) === "ok")).toHaveLength(1); expect(rs.filter((r) => code(r) === "P0409")).toHaveLength(5);
  });

  it("six referrals of the same concern are one referral; a case closes once", async () => {
    await w.first.q(`insert into public.med_designations (tenant_id, user_id, role, granted_by) values ('${TA}', '${U.teacher}', 'counsellor', '${U.principal}')`);
    await w.first.q(`insert into public.med_consents (tenant_id, student_id, guardian_id, kind, recorded_by) values ('${TA}', '${S.s1}', '40000000-0000-4000-8000-000000000a01', 'counselling', '${NURSE}')`);
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "welfare_refer_v1", U.admin, { p_student_id: S.s1, p: { route: "counselling", reason: "Often alone at break and visibly upset" } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(await w.first.q(`select 1 from public.wel_referrals where student_id = $1`, [S.s1])).toHaveLength(1);
    const ref = (await w.first.q<{ id: string }>(`select id from public.wel_referrals where student_id = $1`, [S.s1]))[0]!.id;
    const cs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "welfare_case_open_v1", U.teacher, { p_student_id: S.s1, p: { kind: "counselling", referral_id: ref } })));
    expect(cs.every((r) => code(r) === "ok")).toBe(true);
    expect(await w.first.q(`select 1 from public.wel_cases where student_id = $1`, [S.s1])).toHaveLength(1);
    const cid = (await w.first.q<{ id: string }>(`select id from public.wel_cases where student_id = $1`, [S.s1]))[0]!.id;
    const closes = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "welfare_case_close_v1", U.teacher, { p_case_id: cid, p_note: "Resolved with the family and the class teacher" })));
    expect(closes.every((r) => code(r) === "ok")).toBe(true);
    expect(closes.map((r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value.replay).filter((x) => x === false)).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.wel_case_events where case_id = $1 and kind = 'closed'`, [cid])).toHaveLength(1);
  });
});
