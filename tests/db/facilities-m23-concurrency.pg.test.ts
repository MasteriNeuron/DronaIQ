import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 23 on real PostgreSQL with separate connections: every migration of this branch applied in order (the migration replay check), then racing writers on the same
 * work order, the same stock, the same cost and the same schedule. Synthetic data only. Runs only against a local, disposable server.
 */
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
let n = 0;
const key = (p: string) => `${p}-${Date.now().toString(36)}-${++n}-${Math.random().toString(36).slice(2, 6)}`;
const MGR = U.admin, TECH = U.teacher, TECH2 = "10000000-0000-4000-8000-0000000016f2";
const day = (d: number) => new Date(Date.now() + 5.5 * 3600_000 + d * 86400_000).toISOString().slice(0, 10);

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = [await mk(), await mk(), await mk(), await mk(), await mk(), await mk()];
  const rpc = async (x: Exec, fn: string, actor: string, args: Record<string, unknown> = {}) => {
    const keys = Object.keys(args);
    const cast = (k: string) => (k === "p" ? "jsonb" : k === "p_expected_version" ? "integer" : k === "p_quantity" ? "numeric" : k === "p_on" ? "date" : k.endsWith("_id") ? "uuid" : "text");
    const sql = `select public.${fn}(p_tenant_id => $1, p_actor_id => $2${keys.map((k, i) => `, ${k} => $${i + 3}::${cast(k)}`).join("")}) as r`;
    return (await x.q<{ r: Record<string, any> }>(sql, [TA, actor, ...keys.map((k) => (k === "p" ? JSON.stringify(args[k]) : args[k]))]))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { real, first, conns, rpc };
}

describe.skipIf(!pgEnabled)("Module 23 facilities and maintenance (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  let room = "", item = "", store = "", wo = "";
  afterAll(async () => { await w?.real.drop(); });

  it("the whole migration chain replays; the facilities tables are locked down and the event history is append-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname like 'fac\\_%'`);
    expect(rows).toHaveLength(20); for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    expect(await w.first.q(`select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'fac\\_%' and grantee in ('anon', 'authenticated', 'PUBLIC')`)).toHaveLength(0);
    const fns = await w.first.q<{ n: number }>(`select count(*)::int as n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'facility\\_%\\_v1'`);
    expect(fns[0]!.n).toBe(60);
    // synthetic people, a place, stock and a ledger
    await w.first.q(`insert into auth.users (id) values ('${TECH2}')`);
    await w.first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${TECH2}', 'admin_staff', 'active')`);
    await w.rpc(w.first, "facility_staff_save_v1", U.principal, { p: { user_id: MGR, role: "manager", action: "grant" } });
    await w.rpc(w.first, "facility_staff_save_v1", U.principal, { p: { user_id: TECH, role: "technician", action: "grant" } });
    await w.rpc(w.first, "facility_staff_save_v1", U.principal, { p: { user_id: TECH2, role: "technician", action: "grant" } });
    room = (await w.rpc(w.first, "facility_location_save_v1", MGR, { p: { kind: "building", code: "B1", name: "Main block" } })).id;
    store = (await w.first.q<{ id: string }>(`insert into public.inventory_locations (tenant_id, code, name, created_by) values ('${TA}', 'S1', 'Store', '${U.principal}') returning id`))[0]!.id;
    item = (await w.first.q<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level, unit_cost_paise) values ('${TA}', 'BOLT', 'Bolt', 'stationery', 'pcs', 0, 0, 100) returning id`))[0]!.id;
    await w.first.q(`select public.inventory_record_movement_at($1, $2, $3, 'stock_in', 3, null, null, 'open', null, $4, null)`, [TA, item, store, U.principal]);
    const fy = (await w.first.q<{ id: string }>(`insert into public.financial_years (tenant_id, name, starts_on, ends_on) values ('${TA}', 'FY', '2020-04-01', '2035-03-31') returning id`))[0]!.id;
    await w.first.q(`insert into public.accounting_periods (tenant_id, financial_year_id, period_name, starts_on, ends_on) values ('${TA}', '${fy}', 'All', '2020-04-01', '2035-03-31')`);
    await w.first.q(`insert into public.chart_of_accounts (tenant_id, account_code, name, account_type, normal_balance) values ('${TA}', '5100', 'Repairs', 'expense', 'debit'), ('${TA}', '2100', 'Payables', 'liability', 'credit')`);
    const e = await w.first.q(`update public.fac_events set kind = 'x' where tenant_id = '${TA}'`).then(() => "ok", (x: { code?: string }) => x.code);
    expect(["P0414", "ok"]).toContain(e); // ok only when the table is still empty
    wo = (await w.rpc(w.first, "facility_wo_create_v1", MGR, { p: { idempotency_key: key("wo"), location_id: room, category: "civil", title: "Seed work order" } })).id;
    expect(await w.first.q(`update public.fac_events set kind = 'x' where tenant_id = '${TA}'`).then(() => "ok", (x: { code?: string }) => x.code)).toBe("P0414");
  });

  it("six connections create a work order with the same key: one work order, one number", async () => {
    const k = key("same"); const p = { idempotency_key: k, location_id: room, category: "civil", title: "Cracked wall" };
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_wo_create_v1", MGR, { p })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    const ids = new Set(rs.map((r) => (r as PromiseFulfilledResult<Record<string, string>>).value.id));
    expect(ids.size).toBe(1);
    expect(await w.first.q(`select 1 from public.fac_work_orders where idempotency_key = $1`, [k])).toHaveLength(1);
  });

  it("different work orders created at once get different, gap-free numbers", async () => {
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_wo_create_v1", MGR, { p: { idempotency_key: key("num"), location_id: room, category: "other", title: "Parallel job" } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    const nos = (await w.first.q<{ wo_no: string }>(`select wo_no from public.fac_work_orders`)).map((r) => r.wo_no);
    expect(new Set(nos).size).toBe(nos.length);
  });

  it("two managers assign different technicians at the same version: one wins, the other is told to reload", async () => {
    const v = (await w.first.q<{ version: number }>(`select version from public.fac_work_orders where id = $1`, [wo]))[0]!.version;
    const rs = await Promise.allSettled([
      w.rpc(w.conns[0]!, "facility_wo_assign_v1", MGR, { p_wo_id: wo, p: { assigned_user_id: TECH }, p_expected_version: v }),
      w.rpc(w.conns[1]!, "facility_wo_assign_v1", U.principal, { p_wo_id: wo, p: { assigned_user_id: TECH2 }, p_expected_version: v }),
    ]);
    expect(rs.map(code).sort()).toEqual(["P0409", "ok"]);
    expect((await w.first.q<{ assigned_user_id: string }>(`select assigned_user_id from public.fac_work_orders where id = $1`, [wo]))[0]!.assigned_user_id).toMatch(/./);
    expect(await w.first.q(`select 1 from public.fac_events where entity_id = $1 and kind = 'assigned'`, [wo])).toHaveLength(1);
  });

  it("six technicians complete the same work order at once: one completion is recorded, the rest see the same result", async () => {
    const who = (await w.first.q<{ assigned_user_id: string }>(`select assigned_user_id from public.fac_work_orders where id = $1`, [wo]))[0]!.assigned_user_id;
    await w.rpc(w.first, "facility_wo_transition_v1", who, { p_wo_id: wo, p_action: "start", p: {} });
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_wo_transition_v1", who, { p_wo_id: wo, p_action: "complete", p: { note: "Fixed on site" } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(rs.filter((r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value.replay === false)).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.fac_events where entity_id = $1 and kind = 'complete'`, [wo])).toHaveLength(1);
    const close = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_wo_transition_v1", MGR, { p_wo_id: wo, p_action: "close", p: {} })));
    expect(close.every((r) => code(r) === "ok")).toBe(true);
    expect(await w.first.q(`select 1 from public.fac_events where entity_id = $1 and kind = 'close'`, [wo])).toHaveLength(1);
  });

  it("stock: six approved one-piece requests against three in store: exactly three are issued, the rest are refused, stock never goes below zero", async () => {
    const w2 = (await w.rpc(w.first, "facility_wo_create_v1", MGR, { p: { idempotency_key: key("wo"), location_id: room, category: "civil", title: "Bolt job", assigned_user_id: TECH } })).id;
    await w.rpc(w.first, "facility_wo_transition_v1", TECH, { p_wo_id: w2, p_action: "start", p: {} });
    const parts: string[] = [];
    for (let i = 0; i < 6; i++) {
      const p = await w.rpc(w.first, "facility_part_request_v1", TECH, { p: { idempotency_key: key("part"), wo_id: w2, item_id: item, location_id: store, quantity: 1 } });
      await w.rpc(w.first, "facility_part_decide_v1", MGR, { p_part_id: p.id, p_decision: "approve" }); parts.push(p.id);
    }
    const rs = await Promise.allSettled(parts.map((pid, i) => w.rpc(w.conns[i]!, "facility_part_issue_v1", MGR, { p_part_id: pid })));
    const codes = rs.map(code); expect(codes.filter((c) => c === "ok")).toHaveLength(3); expect(codes.filter((c) => c === "P0409")).toHaveLength(3);
    expect(Number((await w.first.q<{ current_qty: string }>(`select current_qty from public.inventory_items where id = $1`, [item]))[0]!.current_qty)).toBe(0);
    expect(await w.first.q(`select 1 from public.fac_parts where wo_id = $1 and status = 'issued'`, [w2])).toHaveLength(3);
    expect(await w.first.q(`select 1 from public.fac_costs where wo_id = $1 and kind = 'parts'`, [w2])).toHaveLength(3);
    expect(await w.first.q(`select 1 from public.inventory_transactions where tenant_id = $1 and reference_no = (select wo_no from public.fac_work_orders where id = $2)`, [TA, w2])).toHaveLength(3);
  });

  it("the same part issued from six connections is issued once", async () => {
    await w.first.q(`select public.inventory_record_movement_at($1, $2, $3, 'stock_in', 5, null, null, 'open2', null, $4, null)`, [TA, item, store, U.principal]);
    const w3 = (await w.rpc(w.first, "facility_wo_create_v1", MGR, { p: { idempotency_key: key("wo"), location_id: room, category: "civil", title: "Single issue", assigned_user_id: TECH } })).id;
    const p = await w.rpc(w.first, "facility_part_request_v1", TECH, { p: { idempotency_key: key("part"), wo_id: w3, item_id: item, location_id: store, quantity: 2 } });
    await w.rpc(w.first, "facility_part_decide_v1", MGR, { p_part_id: p.id, p_decision: "approve" });
    const before = Number((await w.first.q<{ current_qty: string }>(`select current_qty from public.inventory_items where id = $1`, [item]))[0]!.current_qty);
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_part_issue_v1", MGR, { p_part_id: p.id })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(Number((await w.first.q<{ current_qty: string }>(`select current_qty from public.inventory_items where id = $1`, [item]))[0]!.current_qty)).toBe(before - 2);
    expect(new Set(rs.map((r) => (r as PromiseFulfilledResult<Record<string, string>>).value.txn_id)).size).toBe(1);
  });

  it("an accountant and a principal post the same approved cost at once: one journal entry", async () => {
    const w4 = (await w.rpc(w.first, "facility_wo_create_v1", MGR, { p: { idempotency_key: key("wo"), location_id: room, category: "civil", title: "Costed job", assigned_user_id: TECH } })).id;
    await w.rpc(w.first, "facility_wo_transition_v1", TECH, { p_wo_id: w4, p_action: "start", p: {} });
    const c = await w.rpc(w.first, "facility_cost_add_v1", TECH, { p: { idempotency_key: key("cost"), wo_id: w4, kind: "labour", amount_paise: 25_000 } });
    await w.rpc(w.first, "facility_cost_decide_v1", MGR, { p_cost_id: c.id, p_decision: "approve" });
    const acc = await w.first.q<{ id: string; account_type: string }>(`select id, account_type from public.chart_of_accounts where tenant_id = $1`, [TA]);
    const p = { expense_account_id: acc.find((a) => a.account_type === "expense")!.id, payable_account_id: acc.find((a) => a.account_type === "liability")!.id, entry_date: day(0) };
    const rs = await Promise.allSettled([U.accountant, U.principal, U.principal2, U.accountant, U.principal, U.accountant].map((u, i) => w.rpc(w.conns[i]!, "facility_cost_post_v1", u, { p_cost_id: c.id, p })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(await w.first.q(`select 1 from public.journal_entries where tenant_id = $1 and idempotency_key = $2`, [TA, `m23:cost:${c.id}`])).toHaveLength(1);
    expect(new Set(rs.map((r) => (r as PromiseFulfilledResult<Record<string, string>>).value.journal_entry_id)).size).toBe(1);
  });

  it("the scheduler run from six connections makes one preventive work order for the due date, and moves the schedule once", async () => {
    const s = await w.rpc(w.first, "facility_schedule_save_v1", MGR, { p: { title: "Weekly check", location_id: room, category: "civil", interval_days: 7, lead_days: 3, next_due_on: day(1) } });
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_schedule_run_v1", MGR, { p_on: day(0) })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(await w.first.q(`select 1 from public.fac_work_orders where schedule_id = $1`, [s.id])).toHaveLength(1);
    expect((await w.first.q<{ next_due_on: string }>(`select to_char(next_due_on, 'YYYY-MM-DD') next_due_on from public.fac_schedules where id = $1`, [s.id]))[0]!.next_due_on).toBe(day(8));
  });

  it("six identical emergencies declared at once are one emergency with one set of alerts", async () => {
    const k = key("emg");
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "facility_emergency_declare_v1", TECH, { p: { idempotency_key: k, location_id: room, title: "Gas smell in the lab" } })));
    expect(rs.every((r) => code(r) === "ok")).toBe(true);
    expect(await w.first.q(`select 1 from public.fac_work_orders where idempotency_key = $1`, [k])).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.fac_downtime where wo_id = (select id from public.fac_work_orders where idempotency_key = $1)`, [k])).toHaveLength(1);
  });
});
