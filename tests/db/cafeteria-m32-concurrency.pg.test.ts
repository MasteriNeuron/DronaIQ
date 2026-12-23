import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, S, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 32 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one order for one idempotency key, one payment,
 * one meal per person per window per day, one open shift per counter and per cashier, and stock that never goes below what the store holds.
 * Synthetic data only; a local disposable server only. No message is sent, no provider is contacted and no payment is made: cash and a typed UPI reference only.
 */
const PRIN = U.principal;
const CASHIER1 = "81000000-0000-4000-8000-0000000032c1", CASHIER2 = "81000000-0000-4000-8000-0000000032c2", KITCHEN = "81000000-0000-4000-8000-0000000032c3";
const RICE = "82000000-0000-4000-8000-0000000032a1";
let seq = 0; const key = () => `race-key-${++seq}-m32-idem`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const j = async (x: Exec, sql: string, p: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(sql, p))[0]!.r;
  const fn = (x: Exec, name: string, actor: string, extra: unknown[], sig: string) => j(x, `select public.${name}($1, $2${sig}) r`, [TA, actor, ...extra]);
  await first.q(`insert into auth.users (id) values ('${CASHIER1}'), ('${CASHIER2}'), ('${KITCHEN}')`);
  await first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${CASHIER1}', 'teacher', 'active'), ('${TA}', '${CASHIER2}', 'teacher', 'active'), ('${TA}', '${KITCHEN}', 'teacher', 'active')`);
  await first.q(`insert into public.inventory_items (id, tenant_id, item_code, name, category, unit, current_qty, unit_cost_paise) values ('${RICE}', '${TA}', 'FD-RICE', 'Rice', 'other', 'kg', 10, 6000)`);
  const fac = await fn(first, "caf_facility_save_v1", PRIN, [JSON.stringify({ code: "MESS1", name: "Main Mess", kind: "mess" })], ", $3::jsonb");
  const sub = (name: string, extra: unknown[], sig: string, actor = PRIN) => fn(first, name, actor, extra, sig);
  const pos1 = await sub("caf_counter_save_v1", [fac.id, JSON.stringify({ code: "POS1", name: "Counter one", kind: "pos" })], ", $3, $4::jsonb");
  const pos2 = await sub("caf_counter_save_v1", [fac.id, JSON.stringify({ code: "POS2", name: "Counter two", kind: "pos" })], ", $3, $4::jsonb");
  const win = await sub("caf_window_save_v1", [fac.id, JSON.stringify({ code: "allday", name: "All day", starts_at: "00:00", ends_at: "23:59:59", days: [1, 2, 3, 4, 5, 6, 7] })], ", $3, $4::jsonb");
  for (const [u, r] of [[CASHIER1, "cashier"], [CASHIER2, "cashier"], [KITCHEN, "kitchen"]]) await first.q(`select public.caf_staff_assign_v1($1, $2, $3, $4, $5, null)`, [TA, PRIN, fac.id, u, r]);
  const cat = await sub("caf_category_save_v1", [JSON.stringify({ code: "meals", name: "Meals" })], ", $3::jsonb");
  const recipe = await sub("caf_recipe_save_v1", [JSON.stringify({ facility_id: fac.id, code: "rice", name: "Plain rice", yield_servings: 1, lines: [{ ingredient_name: "Rice", inventory_item_id: RICE, qty_per_serving: 1, unit: "kg" }] })], ", $3::jsonb");
  const item = await sub("caf_item_save_v1", [JSON.stringify({ facility_id: fac.id, category_id: cat.id, recipe_id: recipe.id, code: "RICE", name: "Rice plate", diet: "veg", tax_bps: 500, tax_inclusive: true })], ", $3::jsonb");
  const variant = await sub("caf_variant_save_v1", [item.id, JSON.stringify({ code: "reg", label: "Regular", price_paise: 5000 })], ", $3, $4::jsonb");
  const today = (await first.q<{ d: string }>(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0]!.d;
  await sub("caf_menu_set_v1", [fac.id, JSON.stringify({ window_id: win.id, from: today, item_ids: [item.id] })], ", $3, $4::jsonb");
  const plan = await sub("caf_plan_save_v1", [fac.id, JSON.stringify({ code: "day", name: "Day scholar lunch", kind: "day_scholar", window_ids: [win.id], days: [1, 2, 3, 4, 5, 6, 7] })], ", $3, $4::jsonb");
  for (const s of [S.s1, S.s2]) await sub("caf_enroll_v1", [fac.id, JSON.stringify({ plan_id: plan.id, subject_kind: "student", student_id: s, valid_from: today, valid_to: new Date(Date.parse(today) + 30 * 86400_000).toISOString().slice(0, 10) })], ", $3, $4::jsonb");
  return { real, first, conns, j, fac, pos1, pos2, win, item, variant, recipe, today, sub };
}

describe.skipIf(!pgEnabled)("Module 32 cafeteria, mess and POS (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every cafeteria table is locked down; the audit log is append-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'caf\\_%'`);
    expect(rows.length).toBe(24);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true);
      for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false);
    }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'caf\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(70);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
    await expect(w.first.q(`update public.caf_events set action = 'x.y.z' where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.caf_events where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`truncate public.caf_events`)).rejects.toThrow();
  }, 600_000);

  it("one open shift per counter and per cashier, however many race", async () => {
    const open = (x: Exec, who: string, counter: string, cash = 1000) => x.q(`select public.caf_shift_open_v1($1, $2, $3, $4::jsonb)`, [TA, who, w.fac.id, JSON.stringify({ counter_id: counter, opening_cash_paise: cash, idempotency_key: key() })]);
    // two cashiers fight for one counter, four attempts each
    const same = await Promise.allSettled(w.conns.slice(0, 8).map((x, i) => open(x, i % 2 ? CASHIER1 : CASHIER2, w.pos1.id)));
    expect(same.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_shifts where tenant_id = '${TA}' and counter_id = '${w.pos1.id}' and status = 'open'`))[0]!.n).toBe("1");
    const holder = (await w.first.q<{ cashier_id: string }>(`select cashier_id from public.caf_shifts where tenant_id = '${TA}' and status = 'open'`))[0]!.cashier_id;
    // the holder cannot open a second shift on the other counter
    const second = await Promise.allSettled(w.conns.slice(0, 4).map((x) => open(x, holder, w.pos2.id)));
    expect(second.filter((r) => r.status === "fulfilled").length).toBe(0);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_shifts where tenant_id = '${TA}' and status = 'open'`))[0]!.n).toBe("1");
    expect(holder === CASHIER1 || holder === CASHIER2).toBe(true);
    (w as Any).cashier = holder;
  }, 120_000);

  it("the same idempotency key from eight connections makes exactly one order; a different key makes another", async () => {
    const cashier = (w as Any).cashier as string;
    const k = key();
    const make = (x: Exec, idem: string) => x.q<{ r: Any }>(`select public.caf_order_create_v1($1, $2, $3, $4::jsonb) r`, [TA, cashier, w.fac.id, JSON.stringify({ customer_kind: "guest", guest_name: "Visiting Parent", counter_id: w.pos1.id, idempotency_key: idem, lines: [{ variant_id: w.variant.id, qty: 2 }] })]);
    const res = await Promise.allSettled(w.conns.map((x) => make(x, k)));
    const okIds = res.flatMap((r) => (r.status === "fulfilled" ? [r.value[0]!.r.id as string] : []));
    expect(okIds.length).toBeGreaterThanOrEqual(1);
    expect(new Set(okIds).size).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_orders where tenant_id = '${TA}' and idempotency_key = $1`, [k]))[0]!.n).toBe("1");
    const other = await make(w.conns[0]!, key());
    expect(other[0]!.r.id).not.toBe(okIds[0]);
    (w as Any).orderId = okIds[0];
  }, 120_000);

  it("eight racing checkouts of one order take one payment; the shift counts the sale once", async () => {
    const cashier = (w as Any).cashier as string, order = (w as Any).orderId as string;
    const ck = key();
    const pay = (x: Exec) => x.q<{ r: Any }>(`select public.caf_order_checkout_v1($1, $2, $3, $4::jsonb) r`, [TA, cashier, order, JSON.stringify({ confirm_key: ck, payment_method: "cash", tendered_paise: 20000 })]);
    const res = await Promise.allSettled(w.conns.map(pay));
    expect(res.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const o = (await w.first.q<Any>(`select order_status, payment_status, payment_method, total_paise from public.caf_orders where tenant_id = '${TA}' and id = '${order}'`))[0]!;
    expect(o).toMatchObject({ order_status: "confirmed", payment_status: "paid", payment_method: "cash" });
    const shift = await w.j(w.first, `select public.caf_shift_get_v1($1, $2, (select shift_id from public.caf_orders where id = $3)) r`, [TA, cashier, order]);
    expect(JSON.stringify(shift)).toContain(String(o.total_paise));
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_events where tenant_id = '${TA}' and action = 'order.confirmed' and ref_id = '${order}'`))[0]!.n).toBe("1");
  }, 120_000);

  it("one meal per person per window per day: racing issues end with one issued meal", async () => {
    const issue = (x: Exec, idem: string, student: string) => x.q(`select public.caf_issue_meal_v1($1, $2, $3, $4::jsonb)`, [TA, CASHIER1, w.fac.id, JSON.stringify({ window_id: w.win.id, subject_kind: "student", student_id: student, idempotency_key: idem })]);
    // eight different keys for one student: one meal
    const res = await Promise.allSettled(w.conns.map((x) => issue(x, key(), S.s1)));
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_meal_issues where tenant_id = '${TA}' and student_id = '${S.s1}' and status = 'issued'`))[0]!.n).toBe("1");
    // the same key eight times for another student: one meal, and the replays return it
    const k = key();
    const same = await Promise.allSettled(w.conns.map((x) => issue(x, k, S.s2)));
    expect(same.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_meal_issues where tenant_id = '${TA}' and student_id = '${S.s2}' and status = 'issued'`))[0]!.n).toBe("1");
  }, 120_000);

  it("two productions racing for the same rice: stock never goes below zero and only the one that fits starts", async () => {
    const plan = () => w.j(w.first, `select public.caf_production_plan_v1($1, $2, $3, $4::jsonb) r`, [TA, KITCHEN, w.fac.id, JSON.stringify({ window_id: w.win.id, prod_date: w.today, item_id: w.item.id, planned_servings: 8 })]);
    const a = await plan();
    await w.first.q(`select public.caf_production_cancel_v1($1, $2, $3, 'Replan for race')`, [TA, PRIN, a.id]);
    const p1 = await plan();
    await w.first.q(`select public.caf_production_cancel_v1($1, $2, $3, 'Replan for race')`, [TA, PRIN, p1.id]);
    // two live plans on the same day need different windows or are refused; use two dates when the same window is taken
    const d2 = new Date(Date.parse(w.today) + 86400_000).toISOString().slice(0, 10);
    const mkPlan = (date: string) => w.j(w.first, `select public.caf_production_plan_v1($1, $2, $3, $4::jsonb) r`, [TA, KITCHEN, w.fac.id, JSON.stringify({ window_id: w.win.id, prod_date: date, item_id: w.item.id, planned_servings: 8 })]);
    const pa = await mkPlan(w.today), pb = await mkPlan(d2);
    const start = (x: Exec, id: string) => x.q(`select public.caf_production_start_v1($1, $2, $3)`, [TA, KITCHEN, id]);
    const res = await Promise.allSettled([start(w.conns[0]!, pa.id), start(w.conns[1]!, pb.id), start(w.conns[2]!, pa.id), start(w.conns[3]!, pb.id)]);
    expect(res.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const stock = Number((await w.first.q<{ q: string }>(`select current_qty q from public.inventory_items where id = '${RICE}'`))[0]!.q);
    expect(stock).toBeGreaterThanOrEqual(0);
    expect(stock).toBe(2); // 10 kg, 8 kg taken once; the other plan needed 8 and was refused
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.caf_productions where tenant_id = '${TA}' and status = 'in_preparation'`))[0]!.n).toBe("1");
  }, 120_000);
});
