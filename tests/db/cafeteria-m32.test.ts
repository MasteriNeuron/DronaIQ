import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 32 on one database with M3/M4 (students, guardians), M11 (fees), M17 (inventory), M18 (notices), M25 (documents), M27 (roles), M28 (campus scope) and M31 (hostel).
 * Synthetic people only. Nothing leaves the database: no provider, no message, no payment is made.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const X = { cashier1: id("8", 1), cashier2: id("8", 2), kitchen: id("8", 3), manager: id("8", 4), invop: id("8", 5), auditor: id("8", 6), warden: id("8", 7), mess: id("8", 8), g1: id("7", 1), g2: id("7", 2), staff1: id("8", 9) };
const P = { prin: U.pA, prin2: U.pA2, campusMain: U.cpMain, north: U.office, teacher: U.teacher, acct: U.acct, pB: U.pB };
const SES = id("5", 1);
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const svc = (fn: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, args);
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
let seq = 0; const key = (t = "k") => `${t}-${++seq}-m32-idem`;
// Meal plans run Monday to Saturday by default, so this suite must not depend on the day it happens to run (four tests failed on Sundays).
// The clock starts on a Tuesday morning and keeps ticking; PGlite reads Date.now for now(), so the database follows it.
const CLOCK = "2026-12-15T11:00:00+05:30";
const realNow = Date.now.bind(Date);
const setClock = (at: string | number) => {
  const offset = (typeof at === "number" ? at : Date.parse(at)) - realNow();
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
};
afterAll(() => vi.restoreAllMocks());

let today = "";
const day = (n: number) => new Date(Date.parse(today) + n * 86400_000).toISOString().slice(0, 10);

let F1: Any, F2: Any, W: Any, WN: Any, POS1: Any, POS2: Any, KIT: Any, CAT: Any;
let rice = "", dal = "", oil = "";
let thali: Any, samosa: Any, tea: Any, soldout: Any, recipe: Any, prod1: Any;

beforeAll(async () => {
  setClock(CLOCK);
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  today = (await q<{ d: string }>(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0]!.d;
  await db.exec(`
    insert into auth.users (id) values ${Object.values(X).map((x) => `('${x}')`).join(",")};
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${id("d", 81)}', '${A}', '${X.cashier1}', 'teacher', 'active'), ('${id("d", 82)}', '${A}', '${X.cashier2}', 'teacher', 'active'), ('${id("d", 83)}', '${A}', '${X.kitchen}', 'teacher', 'active'),
      ('${id("d", 84)}', '${A}', '${X.manager}', 'admin_staff', 'active'), ('${id("d", 85)}', '${A}', '${X.invop}', 'admin_staff', 'active'), ('${id("d", 86)}', '${A}', '${X.auditor}', 'admin_staff', 'active'),
      ('${id("d", 87)}', '${A}', '${X.warden}', 'teacher', 'active'), ('${id("d", 88)}', '${A}', '${X.mess}', 'teacher', 'active'), ('${id("d", 89)}', '${A}', '${X.staff1}', 'teacher', 'active'),
      ('${id("d", 91)}', '${A}', '${X.g1}', 'parent', 'active'), ('${id("d", 92)}', '${A}', '${X.g2}', 'parent', 'active');
    update public.students set gender = 'male' where tenant_id = '${A}' and id in ('${stu(1)}', '${stu(2)}', '${stu(3)}', '${stu(4)}', '${stu(5)}');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${id("4", 71)}', '${A}', '${X.g1}', 'Synthetic Guardian One', '+919800000071'), ('${id("4", 72)}', '${A}', '${X.g2}', 'Synthetic Guardian Two', '+919800000072');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values
      ('${A}', '${stu(1)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(2)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(3)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(4)}', '${id("4", 72)}', 'father', true), ('${A}', '${stu(13)}', '${id("4", 72)}', 'father', true);
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SES}', '${A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, unit_cost_paise) values
      ('${A}', 'FD-RICE', 'Rice', 'other', 'kg', 100, 6000), ('${A}', 'FD-DAL', 'Dal', 'other', 'kg', 50, 12000), ('${A}', 'FD-OIL', 'Cooking oil', 'other', 'liter', 1, 15000);
  `);
  const inv = async (c: string) => (await q<{ id: string }>(`select id from public.inventory_items where tenant_id = '${A}' and item_code = '${c}'`))[0]!.id;
  rice = await inv("FD-RICE"); dal = await inv("FD-DAL"); oil = await inv("FD-OIL");
}, 600_000);

const stock = async (itemId: string) => Number((await q<{ current_qty: string }>(`select current_qty from public.inventory_items where tenant_id = '${A}' and id = '${itemId}'`))[0]!.current_qty);
const events = (action: string) => q<{ meta: Any; actor_user_id: string }>(`select meta, actor_user_id from public.caf_events where tenant_id = '${A}' and action = '${action}'`);

describe("1 set-up: facilities, counters, windows, staff", () => {
  it("only a school administrator creates a facility, inside their own campus scope; codes are unique; settings are validated", async () => {
    F1 = await h("caf_facility_save_v1", P.prin, { p: { code: "MESS1", name: "Main Campus Mess", kind: "mess", campus_id: C.main, settings: { max_cashier_discount_bps: 1000, allow_student_charge: true } } });
    expect(F1).toMatchObject({ code: "MESS1", kind: "mess", status: "active", version: 1 });
    F2 = await h("caf_facility_save_v1", P.prin, { p: { code: "CAF2", name: "North Cafeteria", kind: "snack_counter", campus_id: C.north } });
    expect(await code(h("caf_facility_save_v1", P.prin, { p: { code: "MESS1", name: "Duplicate", kind: "mess" } }))).toBe("23505");
    expect(await code(h("caf_facility_save_v1", P.teacher, { p: { code: "XX1", name: "Teacher made", kind: "mess" } }))).toBe("42501");
    expect(await code(h("caf_facility_save_v1", P.north, { p: { code: "XX2", name: "Office made", kind: "mess" } }))).toBe("42501");
    expect(await code(h("caf_facility_save_v1", P.campusMain, { p: { code: "NN1", name: "North by Main admin", kind: "mess", campus_id: C.north } }))).toBe("42501");
    expect(await code(h("caf_facility_save_v1", P.campusMain, { p: { code: "SW1", name: "School wide by campus admin", kind: "mess" } }))).toBe("42501");
    expect(await code(h("caf_facility_save_v1", P.prin, { p: { code: "BAD1", name: "Other school campus", kind: "mess", campus_id: C.bMain } }))).toBe("23503");
    expect(await code(h("caf_facility_save_v1", P.prin, { p: { code: "BAD2", name: "Bad settings", kind: "mess", settings: { gst: 18 } } }))).toBe("22023");
    expect(await code(h("caf_facility_save_v1", P.prin, { p: { code: "BAD3", name: "Bad limit", kind: "mess", settings: { max_cashier_discount_bps: 20000 } } }))).toBe("22023");
    const upd = await h("caf_facility_save_v1", P.campusMain, { p: { id: F1.id, name: "Main Campus Mess Hall", expected_version: 1 } });
    expect(upd).toMatchObject({ name: "Main Campus Mess Hall", version: 2 });
    expect(await code(h("caf_facility_save_v1", P.campusMain, { p: { id: F1.id, name: "Stale", expected_version: 1 } }))).toBe("P0409");
    expect(await code(h("caf_facility_save_v1", P.campusMain, { p: { id: F2.id, name: "Not mine" } }))).toBe("42501");
  });
  it("counters, service windows and closures", async () => {
    POS1 = await h("caf_counter_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "POS1", name: "Counter one", kind: "pos" } });
    POS2 = await h("caf_counter_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "POS2", name: "Counter two", kind: "pos" } });
    KIT = await h("caf_counter_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "KIT", name: "Kitchen", kind: "kitchen" } });
    W = await h("caf_window_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "allday", name: "All day service", starts_at: "00:00", ends_at: "23:59:59", days: [1, 2, 3, 4, 5, 6, 7] } });
    WN = await h("caf_window_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "midnight", name: "Midnight second", starts_at: "00:00:00", ends_at: "00:00:01", days: [1, 2, 3, 4, 5, 6, 7] } });
    expect(await code(h("caf_window_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "bad", name: "Backwards", starts_at: "12:00", ends_at: "11:00" } }))).toBe("23514");
    expect(await code(h("caf_counter_save_v1", P.prin, { p_facility_id: F1.id, p: { code: "POS1", name: "Dup", kind: "pos" } }))).toBe("23505");
    expect(await code(h("caf_counter_save_v1", X.cashier1, { p_facility_id: F1.id, p: { code: "Z", name: "Not staff", kind: "pos" } }))).toBe("42501");
    const cl = await h("caf_closure_set_v1", P.prin, { p_facility_id: F1.id, p_on: day(5), p_reason: "Founders day holiday" });
    expect(cl.closed_on).toBe(day(5));
    expect((await h("caf_closure_remove_v1", P.prin, { p_facility_id: F1.id, p_on: day(5) })).removed).toBe(1);
    await h("caf_closure_set_v1", P.prin, { p_facility_id: F1.id, p_on: day(2), p_reason: "Founders day holiday" });
  });
  it("staff are assigned by an administrator only, to the right campus; roles map to separate capabilities", async () => {
    expect(await code(h("caf_staff_assign_v1", P.prin, { p_facility_id: F1.id, p_user_id: X.g1, p_role: "cashier" }))).toBe("22023");
    for (const [u, r] of [[X.cashier1, "cashier"], [X.cashier2, "cashier"], [X.kitchen, "kitchen"], [X.manager, "manager"], [X.invop, "inventory"], [X.auditor, "auditor"]] as const) await h("caf_staff_assign_v1", P.prin, { p_facility_id: F1.id, p_user_id: u, p_role: r });
    expect(await code(h("caf_staff_assign_v1", X.manager, { p_facility_id: F1.id, p_user_id: X.staff1, p_role: "cashier" }))).toBe("42501");
    expect(await code(h("caf_staff_assign_v1", P.campusMain, { p_facility_id: F2.id, p_user_id: X.staff1, p_role: "cashier" }))).toBe("42501");
    const caps = async (u: string) => (await h("caf_facility_get_v1", u, { p_facility_id: F1.id })).my_capabilities as string[];
    expect(await caps(X.cashier1)).toEqual(expect.arrayContaining(["pos", "serve", "view"])); expect(await caps(X.cashier1)).not.toContain("approve");
    expect(await caps(X.kitchen)).toEqual(expect.arrayContaining(["kitchen", "serve"])); expect(await caps(X.kitchen)).not.toContain("pos");
    expect(await caps(X.manager)).toEqual(expect.arrayContaining(["approve", "menu", "pos", "report"])); expect(await caps(X.manager)).not.toContain("manage");
    expect(await caps(X.auditor)).toEqual(expect.arrayContaining(["audit", "report"])); expect(await caps(X.auditor)).not.toContain("pos");
    expect(await caps(X.invop)).toEqual(expect.arrayContaining(["stock"])); expect(await caps(P.acct)).toEqual(expect.arrayContaining(["report", "settle", "view"])); expect(await caps(P.acct)).not.toContain("pos");
    expect(await caps(P.prin)).toContain("manage");
    expect(await code(h("caf_facility_get_v1", X.g1, { p_facility_id: F1.id }))).toBe("42501");
    expect(await code(h("caf_facility_get_v1", P.teacher, { p_facility_id: F1.id }))).toBe("42501");
    expect(await code(h("caf_facility_get_v1", P.pB, { p_facility_id: F1.id }, B))).toBe("P0404");
    expect((await h("caf_facilities_v1", X.cashier1)).map((f: Any) => f.code)).toEqual(["MESS1"]);
    expect((await h("caf_facilities_v1", P.campusMain)).map((f: Any) => f.code)).toEqual(["MESS1"]);
    expect(await h("caf_facilities_v1", P.teacher)).toEqual([]);
    const full = await h("caf_facility_get_v1", P.prin, { p_facility_id: F1.id });
    expect(full.counters).toHaveLength(3); expect(full.windows).toHaveLength(2); expect(full.staff.length).toBe(6);
    expect((await h("caf_facility_get_v1", X.cashier1, { p_facility_id: F1.id })).staff).toBeNull();
    const ended = await h("caf_staff_end_v1", P.prin, { p_staff_id: full.staff.find((s: Any) => s.role === "auditor").id });
    expect(ended.status).toBe("ended");
    await h("caf_staff_assign_v1", P.prin, { p_facility_id: F1.id, p_user_id: X.auditor, p_role: "auditor" });
  });
});

describe("2 catalogue, prices, tax and allergens", () => {
  it("categories and items: a manager manages their facility's catalogue; allergens are declared, not verified; tax is configurable", async () => {
    CAT = await h("caf_category_save_v1", X.manager, { p: { code: "meals", name: "Meals" } });
    expect(await code(h("caf_category_save_v1", X.cashier1, { p: { code: "x1", name: "Cashier made" } }))).toBe("42501");
    thali = await h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "THALI", name: "Veg Thali", diet: "veg", allergens: ["Milk", " gluten ", "milk"], nutrition: { kcal: 650 }, tax_bps: 500, tax_inclusive: true, tax_label: "GST 5%" } });
    expect(thali.allergens).toEqual(["gluten", "milk"]); expect(thali.allergen_notice).toMatch(/not independently verified/);
    samosa = await h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "SAMOSA", name: "Samosa", diet: "veg", tax_bps: 1200, tax_inclusive: false, tax_label: "GST 12%" } });
    tea = await h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "TEA", name: "Tea", diet: "veg" } });
    soldout = await h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "KHEER", name: "Kheer", diet: "veg" } });
    expect(await code(h("caf_item_save_v1", X.cashier1, { p: { facility_id: F1.id, category_id: CAT.id, code: "BAD", name: "Cashier item", diet: "veg" } }))).toBe("42501");
    expect(await code(h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "THALI", name: "Dup", diet: "veg" } }))).toBe("23505");
    expect(await code(h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "BAD2", name: "Bad diet", diet: "carnivore" } }))).toBe("23514");
    expect(await code(h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "BAD3", name: "Bad tax", diet: "veg", tax_bps: 20000 } }))).toBe("23514");
    expect(await code(h("caf_item_save_v1", X.manager, { p: { facility_id: F2.id, category_id: CAT.id, code: "BAD4", name: "Other facility", diet: "veg" } }))).toBe("42501");
    expect(await code(h("caf_item_save_v1", X.manager, { p: { category_id: CAT.id, code: "BAD5", name: "School wide by manager", diet: "veg" } }))).toBe("42501");
    const sw = await h("caf_item_save_v1", P.prin, { p: { category_id: CAT.id, code: "WATER", name: "Packaged water", diet: "vegan" } });
    expect(sw.facility_id).toBeNull();
    const up = await h("caf_item_save_v1", X.manager, { p: { id: thali.id, name: "Veg Thali Special", expected_version: thali.version } });
    expect(up.name).toBe("Veg Thali Special"); expect(up.version).toBe(thali.version + 1);
    expect(await code(h("caf_item_save_v1", X.manager, { p: { id: thali.id, name: "Stale", expected_version: thali.version } }))).toBe("P0409");
    thali = up;
  });
  it("prices change only with manager authority, every change is versioned, and the item can be disabled or archived", async () => {
    for (const [it, code2, label, price] of [[thali, "reg", "Regular", 8000], [thali, "mini", "Mini", 5000], [samosa, "one", "One piece", 1500], [tea, "cup", "Cup", 1000], [soldout, "bowl", "Bowl", 2000]] as const) {
      const v = await h("caf_variant_save_v1", X.manager, { p_item_id: it.id, p: { code: code2, label, price_paise: price } });
      expect(v.price_paise).toBe(price);
    }
    expect(await code(h("caf_variant_save_v1", X.cashier1, { p_item_id: thali.id, p: { code: "reg", price_paise: 100 } }))).toBe("42501");
    expect(await code(h("caf_variant_save_v1", X.kitchen, { p_item_id: thali.id, p: { code: "reg", price_paise: 100 } }))).toBe("42501");
    expect(await code(h("caf_variant_save_v1", P.acct, { p_item_id: thali.id, p: { code: "reg", price_paise: 100 } }))).toBe("42501");
    expect(await code(h("caf_variant_save_v1", X.manager, { p_item_id: thali.id, p: { code: "neg", label: "Negative", price_paise: -5 } }))).toBe("23514");
    const ch = await h("caf_variant_save_v1", X.manager, { p_item_id: thali.id, p: { code: "reg", price_paise: 8500 } });
    expect(ch.price_paise).toBe(8500);
    expect((await events("item.price_changed")).some((e) => e.meta.from_paise === 8000 && e.meta.to_paise === 8500 && e.actor_user_id === X.manager)).toBe(true);
    const versions = await h("caf_item_versions_v1", X.manager, { p_item_id: thali.id });
    expect(versions.length).toBeGreaterThanOrEqual(5); expect(versions[0].snapshot.variants.find((v: Any) => v.code === "reg").price_paise).toBe(8500);
    expect(await code(q(`update public.caf_item_versions set reason = 'x' where tenant_id = '${A}'`))).not.toBe("");
    await h("caf_variant_save_v1", X.manager, { p_item_id: thali.id, p: { code: "reg", price_paise: 8000 } });
    const items = await h("caf_items_v1", X.cashier1, { p_facility_id: F1.id });
    expect(items.map((i: Any) => i.code)).toEqual(expect.arrayContaining(["THALI", "SAMOSA", "TEA", "WATER"]));
    expect(items.find((i: Any) => i.code === "THALI").variants).toHaveLength(2);
    expect(await code(h("caf_items_v1", X.cashier1, { p_facility_id: F2.id }))).toBe("42501");
    expect(await code(h("caf_item_versions_v1", X.cashier1, { p_item_id: thali.id }))).toBe("42501");
    expect(await code(h("caf_item_status_v1", X.cashier1, { p_item_id: tea.id, p_status: "disabled" }))).toBe("42501");
  });
});

describe("3 menus: daily, weekly, sold out", () => {
  it("a manager sets a menu for a range; closures and non-service days are skipped; past days and inactive items are refused", async () => {
    const r = await h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: today, to: day(6), item_ids: [thali.id, samosa.id, tea.id, soldout.id], planned_qty: 200 } });
    expect(r.entries).toBe(6 * 4);
    expect(await code(h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: day(-1), item_ids: [tea.id] } }))).toBe("22023");
    expect(await code(h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: today, to: day(40), item_ids: [tea.id] } }))).toBe("22023");
    expect(await code(h("caf_menu_set_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, from: today, item_ids: [tea.id] } }))).toBe("42501");
    expect(await code(h("caf_menu_set_v1", X.kitchen, { p_facility_id: F1.id, p: { window_id: W.id, from: today, item_ids: [tea.id] } }))).toBe("42501");
    expect(await code(h("caf_menu_set_v1", P.campusMain, { p_facility_id: F2.id, p: { window_id: W.id, from: today, item_ids: [tea.id] } }))).toBe("42501");
    expect(await code(h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: id("9", 1), from: today, item_ids: [tea.id] } }))).toBe("P0404");
    const menu = await h("caf_menu_v1", X.cashier1, { p_facility_id: F1.id, p_from: today, p_to: day(1) });
    expect(menu.entries).toHaveLength(8); expect(menu.entries[0].item.allergen_notice).toBeDefined();
    expect(JSON.stringify(menu)).not.toMatch(/created_by|cost/);
    expect(await code(h("caf_menu_v1", P.teacher, { p_facility_id: F1.id, p_from: today }))).toBe("42501");
    expect(await code(h("caf_menu_v1", P.pB, { p_facility_id: F1.id, p_from: today }, B))).toBe("P0404");
    const replaced = await h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: day(6), item_ids: [thali.id, tea.id, soldout.id], replace: true } });
    expect(replaced.entries).toBe(3);
    const m6 = await h("caf_menu_v1", X.manager, { p_facility_id: F1.id, p_from: day(6) });
    expect(m6.entries.map((e: Any) => e.item.code).sort()).toEqual(["KHEER", "TEA", "THALI"]);
  });
  it("sold out is a kitchen decision and blocks the sale; cancelling an entry needs the menu role; disabling an item pulls it from future menus", async () => {
    const e = (await h("caf_menu_v1", X.kitchen, { p_facility_id: F1.id, p_from: today })).entries.find((x: Any) => x.item.code === "KHEER");
    expect((await h("caf_menu_entry_status_v1", X.kitchen, { p_entry_id: e.id, p_status: "sold_out" })).status).toBe("sold_out");
    expect(await code(h("caf_menu_entry_status_v1", X.kitchen, { p_entry_id: e.id, p_status: "cancelled" }))).toBe("42501");
    expect(await code(h("caf_menu_entry_status_v1", X.cashier1, { p_entry_id: e.id, p_status: "available" }))).toBe("42501");
    const bad = await h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "OLD", name: "Old item", diet: "veg" } });
    await h("caf_variant_save_v1", X.manager, { p_item_id: bad.id, p: { code: "one", label: "One", price_paise: 100 } });
    await h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: day(1), item_ids: [bad.id] } });
    expect((await h("caf_item_status_v1", X.manager, { p_item_id: bad.id, p_status: "archived" })).status).toBe("archived");
    expect(await code(h("caf_item_status_v1", X.manager, { p_item_id: bad.id, p_status: "active" }))).toBe("P0409");
    expect(await q(`select 1 from public.caf_menu_entries where tenant_id = '${A}' and item_id = '${bad.id}' and status <> 'cancelled'`)).toHaveLength(0);
    expect(await code(h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: day(1), item_ids: [bad.id] } }))).toBe("P0409");
    const noPrice = await h("caf_item_save_v1", X.manager, { p: { facility_id: F1.id, category_id: CAT.id, code: "NOPRICE", name: "No price", diet: "veg" } });
    expect(await code(h("caf_menu_set_v1", X.manager, { p_facility_id: F1.id, p: { window_id: W.id, from: day(1), item_ids: [noPrice.id] } }))).toBe("22023");
  });
});

describe("4 recipes, kitchen production, M17 stock and waste", () => {
  it("recipe quantities are per serving, tied to M17 items and units; the batch maths rounds up and shows stock", async () => {
    expect(await code(h("caf_recipe_save_v1", X.cashier1, { p: { facility_id: F1.id, code: "rice_dal", name: "Rice and dal", yield_servings: 50, lines: [] } }))).toBe("42501");
    recipe = await h("caf_recipe_save_v1", X.kitchen, { p: { facility_id: F1.id, code: "rice_dal", name: "Rice and dal", yield_servings: 50, lines: [
      { ingredient_name: "Rice", inventory_item_id: rice, qty_per_serving: 0.12, unit: "kg" }, { ingredient_name: "Dal", inventory_item_id: dal, qty_per_serving: 0.05, unit: "kg" }, { ingredient_name: "Salt and spices", qty_per_serving: 0.01, unit: "kg" }] } });
    expect(recipe.lines).toHaveLength(3);
    expect(await code(h("caf_recipe_save_v1", X.kitchen, { p: { facility_id: F1.id, code: "bad_unit", name: "Bad unit", yield_servings: 5, lines: [{ ingredient_name: "Rice", inventory_item_id: rice, qty_per_serving: 1, unit: "liter" }] } }))).toBe("22023");
    expect(await code(h("caf_recipe_save_v1", X.kitchen, { p: { facility_id: F1.id, code: "bad_qty", name: "Bad qty", yield_servings: 5, lines: [{ ingredient_name: "Rice", inventory_item_id: rice, qty_per_serving: 0, unit: "kg" }] } }))).toBe("23514");
    expect(await code(h("caf_recipe_save_v1", X.kitchen, { p: { facility_id: F1.id, code: "bad_item", name: "Bad item", yield_servings: 5, lines: [{ ingredient_name: "Ghost", inventory_item_id: id("9", 9), qty_per_serving: 1, unit: "kg" }] } }))).toBe("P0404");
    const sc = await h("caf_recipe_scale_v1", X.kitchen, { p_recipe_id: recipe.id, p_servings: 120 });
    expect(sc.batches).toBe(3);
    expect(sc.requirements.find((r: Any) => r.ingredient_name === "Rice")).toMatchObject({ required_qty: 14.4, in_stock: 100, short: false });
    expect(sc.requirements.find((r: Any) => r.ingredient_name === "Dal").required_qty).toBe(6);
    expect(sc.requirements.find((r: Any) => r.ingredient_name === "Salt and spices")).toMatchObject({ linked: false });
    expect(await code(h("caf_recipe_scale_v1", X.kitchen, { p_recipe_id: recipe.id, p_servings: 0 }))).toBe("22023");
    expect((await h("caf_recipe_get_v1", X.manager, { p_recipe_id: recipe.id })).cost_per_serving_paise).toBe(Math.round(0.12 * 6000 + 0.05 * 12000));
    expect((await h("caf_recipe_get_v1", X.kitchen, { p_recipe_id: recipe.id })).cost_per_serving_paise).toBeNull();
    expect(await code(h("caf_recipe_get_v1", X.cashier1, { p_recipe_id: recipe.id }))).toBe("42501");
    await h("caf_item_save_v1", X.manager, { p: { id: thali.id, recipe_id: recipe.id } });
  });
  it("starting production issues stock through M17 in one step; short stock rolls everything back; a second start is refused", async () => {
    const before = [await stock(rice), await stock(dal)];
    prod1 = await h("caf_production_plan_v1", X.kitchen, { p_facility_id: F1.id, p: { window_id: W.id, prod_date: today, item_id: thali.id, planned_servings: 100 } });
    expect(prod1.requirements.find((r: Any) => r.ingredient_name === "Rice").required_qty).toBe(12);
    expect(await code(h("caf_production_plan_v1", X.kitchen, { p_facility_id: F1.id, p: { window_id: W.id, prod_date: today, item_id: thali.id, planned_servings: 10 } }))).toBe("P0409");
    expect(await code(h("caf_production_plan_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, prod_date: day(1), item_id: thali.id, planned_servings: 10 } }))).toBe("42501");
    expect(await code(h("caf_production_start_v1", X.cashier1, { p_production_id: prod1.id }))).toBe("42501");
    const started = await h("caf_production_start_v1", X.kitchen, { p_production_id: prod1.id });
    expect(started.status).toBe("in_preparation"); expect(started.unlinked_ingredients).toEqual(["Salt and spices"]);
    expect(await stock(rice)).toBe(before[0]! - 12); expect(await stock(dal)).toBe(before[1]! - 5);
    const tx = await q<{ txn_type: string; quantity: string; reference_no: string }>(`select txn_type, quantity, reference_no from public.inventory_transactions where tenant_id = '${A}' and reference_no = 'caf:prod:${prod1.id}' order by quantity desc`);
    expect(tx).toHaveLength(2); expect(tx[0]).toMatchObject({ txn_type: "issue", quantity: "12.00" });
    expect(started.consumption.find((c: Any) => c.ingredient_name === "Rice")).toMatchObject({ required_qty: 12, consumed_qty: 12 });
    expect(started.cost_paise).toBeNull();
    expect(await code(h("caf_production_start_v1", X.kitchen, { p_production_id: prod1.id }))).toBe("P0409");
    // short stock: oil has 1 liter. A recipe needing 5 liters fails and leaves rice untouched.
    const rec2 = await h("caf_recipe_save_v1", X.kitchen, { p: { facility_id: F1.id, code: "fry", name: "Fried snack", yield_servings: 10, lines: [{ ingredient_name: "Rice", inventory_item_id: rice, qty_per_serving: 0.1, unit: "kg" }, { ingredient_name: "Oil", inventory_item_id: oil, qty_per_serving: 0.5, unit: "liter" }] } });
    await h("caf_item_save_v1", X.manager, { p: { id: samosa.id, recipe_id: rec2.id } });
    const pr2 = await h("caf_production_plan_v1", X.kitchen, { p_facility_id: F1.id, p: { window_id: W.id, prod_date: today, item_id: samosa.id, planned_servings: 10 } });
    expect(pr2.requirements.find((r: Any) => r.ingredient_name === "Oil")).toMatchObject({ required_qty: 5, short: true });
    const mid = [await stock(rice), await stock(oil)];
    expect(await code(h("caf_production_start_v1", X.kitchen, { p_production_id: pr2.id }))).toBe("P0409");
    expect([await stock(rice), await stock(oil)]).toEqual(mid);
    expect((await h("caf_production_get_v1", X.kitchen, { p_production_id: pr2.id })).status).toBe("planned");
    expect(await q(`select 1 from public.caf_consumption where tenant_id = '${A}' and production_id = '${pr2.id}'`)).toHaveLength(0);
    expect(await q(`select 1 from public.inventory_transactions where tenant_id = '${A}' and reference_no = 'caf:prod:${pr2.id}'`)).toHaveLength(0);
    expect((await h("caf_dashboard_v1", X.kitchen, { p_facility_id: F1.id })).stock_short_for_today).toEqual(["Oil"]);
    await h("caf_production_cancel_v1", X.kitchen, { p_production_id: pr2.id, p_reason: "Not enough oil today" });
  });
  it("ready, serving and close: servings must reconcile; unused ingredients return to M17; waste is costed; the batch is then closed", async () => {
    const pr = prod1;
    expect(await code(h("caf_production_close_v1", X.kitchen, { p_production_id: pr.id, p: { served_servings: 1 } }))).toBe("P0409");
    expect(await code(h("caf_production_advance_v1", X.kitchen, { p_production_id: pr.id, p_to: "ready" }))).toBe("22023");
    expect(await code(h("caf_production_advance_v1", X.kitchen, { p_production_id: pr.id, p_to: "serving" }))).toBe("P0409");
    expect((await h("caf_production_advance_v1", X.kitchen, { p_production_id: pr.id, p_to: "ready", p_produced: 98 })).produced_servings).toBe(98);
    expect((await h("caf_production_advance_v1", X.kitchen, { p_production_id: pr.id, p_to: "serving" })).status).toBe("serving");
    expect(await code(h("caf_production_close_v1", X.kitchen, { p_production_id: pr.id, p: { served_servings: 90, leftover_servings: 4, wasted_servings: 1 } }))).toBe("22023");
    const riceNow = await stock(rice);
    expect(await code(h("caf_production_close_v1", X.kitchen, { p_production_id: pr.id, p: { served_servings: 90, leftover_servings: 4, wasted_servings: 4, returned_ingredients: [{ inventory_item_id: rice, qty: 99 }] } }))).toBe("22023");
    expect(await stock(rice)).toBe(riceNow);
    const closed = await h("caf_production_close_v1", X.kitchen, { p_production_id: pr.id, p: { served_servings: 90, leftover_servings: 4, wasted_servings: 4, waste_reason: "overproduction", returned_ingredients: [{ inventory_item_id: rice, qty: 0.5 }] } });
    expect(closed).toMatchObject({ status: "closed", served_servings: 90, leftover_servings: 4 });
    expect(await stock(rice)).toBe(riceNow + 0.5);
    expect(closed.consumption.find((c: Any) => c.ingredient_name === "Rice").consumed_qty).toBe(11.5);
    const w = await q<{ qty: number; cost_paise: string }>(`select qty, cost_paise from public.caf_waste where tenant_id = '${A}' and production_id = '${pr.id}'`);
    expect(w[0]!.qty).toBe(4);
    const cost = Math.round(11.5 * 6000) + Math.round(5 * 12000);
    expect(Number(w[0]!.cost_paise)).toBe(Math.round(cost / 98) * 4);
    expect(await code(h("caf_production_cancel_v1", X.kitchen, { p_production_id: pr.id, p_reason: "Too late" }))).toBe("P0409");
    expect((await h("caf_production_get_v1", X.manager, { p_production_id: pr.id })).cost_paise).toBe(cost);
    expect((await h("caf_production_get_v1", X.kitchen, { p_production_id: pr.id })).cost_paise).toBeNull();
    const k = key("waste");
    const wr = await h("caf_waste_record_v1", X.kitchen, { p_facility_id: F1.id, p: { item_id: thali.id, qty: 3, reason: "plate_waste", idempotency_key: k } });
    expect(Number(wr.cost_paise)).toBe(3 * Math.round(0.12 * 6000 + 0.05 * 12000));
    expect((await h("caf_waste_record_v1", X.kitchen, { p_facility_id: F1.id, p: { item_id: thali.id, qty: 3, reason: "plate_waste", idempotency_key: k } })).replayed).toBe(true);
    expect(await q(`select 1 from public.caf_waste where tenant_id = '${A}' and idempotency_key = '${k}'`)).toHaveLength(1);
    expect(await code(h("caf_waste_record_v1", X.cashier1, { p_facility_id: F1.id, p: { qty: 1, reason: "other", idempotency_key: key() } }))).toBe("42501");
    expect(await code(h("caf_waste_record_v1", X.kitchen, { p_facility_id: F1.id, p: { qty: 1, reason: "mystery", idempotency_key: key() } }))).toBe("23514");
    expect((await h("caf_productions_v1", X.cashier1, { p_facility_id: F1.id, p_from: today })).every((p: Any) => p.cost_paise === null)).toBe(true);
  });
});

const msg = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { return (e as Error).message; } throw new Error("expected an error"); };
let hostelId = "", hostelPlan: Any, dayPlan: Any, staffPlan: Any, guestPlan: Any, enrol2: Any;
const win = (a: number, b: number) => ({ from_at: new Date(Date.now() + a * 3600_000).toISOString(), to_at: new Date(Date.now() + b * 3600_000).toISOString() });

describe("5 entitlements, plans, hostel eligibility (M31) and meal issue", () => {
  it("M31 boarders: checked-in boarders are built through the real M31 contract", async () => {
    const hostel = await h("hst_hostel_create_v1", P.prin, { p: { code: "BH1", name: "Boys Hostel One", kind: "boys", campus_id: C.main } });
    hostelId = hostel.id;
    await h("hst_building_set_v1", P.prin, { p_hostel_id: hostelId, p: { code: "A", name: "Block A", floors: 2 } });
    const rt = await h("hst_room_type_set_v1", P.prin, { p: { code: "triple", name: "Triple room", bed_capacity: 3 } });
    const bld = (await h("hst_hostel_get_v1", P.prin, { p_hostel_id: hostelId })).buildings[0].id;
    const room = await h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { building_id: bld, room_type_id: rt.id, room_no: "101", floor_no: 1 } });
    await h("hst_beds_generate_v1", P.prin, { p_room_id: room.id });
    await h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: X.warden, p_role: "warden" });
    await h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: X.mess, p_role: "mess_incharge" });
    for (const s of [1, 2]) {
      const a = await h("hst_apply_v1", X.g1, { p: { student_id: stu(s), academic_session_id: SES, hostel_id: hostelId, idempotency_key: key("app") } });
      await h("hst_application_decide_v1", P.prin, { p_application_id: a.id, p_decision: "approve" });
      const off = await h("hst_offer_v1", P.prin, { p_application_id: a.id });
      await h("hst_offer_respond_v1", X.g1, { p_allocation_id: off.id, p_accept: true });
      await h("hst_check_in_v1", X.warden, { p_allocation_id: off.id });
    }
    const roster = await h("hst_mess_roster_v1", X.mess, { p_hostel_id: hostelId, p_on: today });
    expect(roster.boarders.map((b: Any) => b.student_id).sort()).toEqual([stu(1), stu(2)]);
    expect(Object.keys(roster.boarders[0]).sort()).toEqual(["away", "class_label", "room_no", "student_id", "student_name"]);
  });
  it("plans are set up by a manager role; a plan belongs to one facility's windows", async () => {
    hostelPlan = await h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "hostel_full", name: "Hostel full board", kind: "hostel", window_ids: [W.id] } });
    dayPlan = await h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "day_lunch", name: "Day scholar lunch", kind: "day_scholar", window_ids: [W.id], allow_charge: true } });
    staffPlan = await h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "staff_lunch", name: "Staff lunch", kind: "staff", window_ids: [W.id] } });
    guestPlan = await h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "guest_pass", name: "Guest pass", kind: "guest", window_ids: [W.id] } });
    await h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "sponsored_a", name: "Sponsored meals", kind: "sponsored", window_ids: [WN.id] } });
    expect(await code(h("caf_plan_save_v1", X.cashier1, { p_facility_id: F1.id, p: { code: "x_plan", name: "Cashier plan", kind: "staff", window_ids: [W.id] } }))).toBe("42501");
    expect(await code(h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "bad_win", name: "Bad window", kind: "staff", window_ids: [id("9", 3)] } }))).toBe("P0404");
    expect(await code(h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "bad_kind", name: "Bad kind", kind: "vip", window_ids: [W.id] } }))).toBe("23514");
    expect((await h("caf_plans_v1", X.cashier1, { p_facility_id: F1.id })).length).toBe(5);
  });
  it("enrolment: students, staff and guests; the right campus; a hostel plan needs a live M31 boarder; overlaps are refused", async () => {
    const e = (s: number, plan: Any, extra: Record<string, unknown> = {}) => ({ plan_id: plan.id, subject_kind: "student", student_id: stu(s), valid_from: day(-3), valid_to: day(60), ...extra });
    const enrol1 = await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(1, hostelPlan, { hostel_id: hostelId }) });
    expect(enrol1).toMatchObject({ status: "active", billing_state: "not_required", hostel_id: hostelId });
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(3, hostelPlan, { hostel_id: hostelId }) }))).toBe("P0409");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(2, hostelPlan) }))).toBe("22023");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(1, hostelPlan, { hostel_id: hostelId }) }))).toBe("P0409");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(13, dayPlan) }))).toBe("42501");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(3, staffPlan) }))).toBe("22023");
    expect(await code(h("caf_enroll_v1", X.cashier1, { p_facility_id: F1.id, p: e(3, dayPlan) }))).toBe("42501");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(3, dayPlan, { valid_to: day(900) }) }))).toBe("23514");
    enrol2 = await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(3, dayPlan, { charge_limit_paise: 20000 }) });
    await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: e(4, dayPlan) });
    expect(enrol2.charge_limit_paise).toBe(20000);
    const st = await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: staffPlan.id, subject_kind: "staff", staff_user_id: X.staff1, valid_from: day(-1), valid_to: day(30) } });
    expect(st.subject_kind).toBe("staff");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: staffPlan.id, subject_kind: "staff", staff_user_id: X.g1, valid_from: day(-1), valid_to: day(30) } }))).toBe("P0404");
    const gu = await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: guestPlan.id, subject_kind: "guest", guest_name: "Visiting Examiner", valid_from: day(0), valid_to: day(2) } });
    expect(gu.guest_name).toBe("Visiting Examiner");
    expect(await code(h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: guestPlan.id, subject_kind: "guest", guest_name: "visiting examiner", valid_from: day(1), valid_to: day(3) } }))).toBe("P0409");
    const list = await h("caf_enrollments_v1", X.cashier1, { p_facility_id: F1.id });
    expect(list.length).toBeGreaterThanOrEqual(5); expect(list.find((x: Any) => x.student_id === stu(1)).student_name).toBe("Synthetic 1");
    expect(await code(h("caf_enrollments_v1", X.invop, { p_facility_id: F1.id }))).toBe("42501");
    expect((await q(`select 1 from public.in_app_notifications where tenant_id = '${A}' and user_id = '${X.g1}' and title = 'Meal plan started'`)).length).toBeGreaterThan(0);
  });
  it("a Monday to Saturday plan does not serve on a Sunday", async () => {
    const ask = () => h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(1) } });
    const resume = Date.now();
    setClock("2026-12-20T11:00:00+05:30");
    try {
      expect(await ask()).toMatchObject({ ok: false, reason: "day_not_in_plan", service_date: "2026-12-20" });
    } finally {
      setClock(resume + 1000);
    }
    expect(await ask()).toMatchObject({ ok: true, service_date: "2026-12-15" });
  });
  it("meal issue: live eligibility, one entitlement meal per person per window per day, idempotent retries", async () => {
    const issue = (actor: string, s: number, k = key("meal"), extra: Record<string, unknown> = {}) => h("caf_issue_meal_v1", actor, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(s), idempotency_key: k, ...extra } });
    const elig = await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(1) } });
    expect(elig).toMatchObject({ ok: true, plan_kind: "hostel" });
    const k = key("meal"); const m1 = await issue(X.cashier1, 1, k);
    expect(m1).toMatchObject({ status: "issued", kind: "entitlement", student_id: stu(1) });
    expect((await issue(X.cashier1, 1, k)).replayed).toBe(true);
    expect(await msg(issue(X.cashier1, 1))).toMatch(/not_eligible:already_issued/);
    expect(await code(issue(X.cashier2, 1))).toBe("P0409");
    expect(await q(`select 1 from public.caf_meal_issues where tenant_id = '${A}' and student_id = '${stu(1)}' and status = 'issued'`)).toHaveLength(1);
    expect(await msg(issue(X.cashier1, 5))).toMatch(/not_eligible:no_plan/);
    expect(await msg(h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: WN.id, subject_kind: "student", student_id: stu(3), idempotency_key: key() } }))).toMatch(/not_eligible:(window_not_in_plan|window_closed)/);
    expect(await code(issue(X.cashier1, 13))).toBe("42501");
    expect(await code(issue(X.g2, 3))).toBe("42501");
    expect(await code(issue(P.pB, 3))).toBe("42501");
    expect(await code(h("caf_issue_meal_v1", P.pB, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(3), idempotency_key: key() } }, B))).toBe("P0404");
    expect(await code(h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(3), idempotency_key: "short" } }))).toBe("22023");
    await issue(X.cashier2, 3);
    await h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "staff", staff_user_id: X.staff1, idempotency_key: key() } });
    await h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "guest", guest_name: "Visiting Examiner", idempotency_key: key() } });
    expect(await code(h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "guest", guest_name: "VISITING EXAMINER", idempotency_key: key() } }))).toBe("P0409");
    const served = await h("caf_issues_v1", X.cashier1, { p_facility_id: F1.id, p_date: today });
    expect(served.length).toBe(4);
    const v = await h("caf_issue_void_v1", X.manager, { p_issue_id: m1.id, p_reason: "Served to the wrong child" });
    expect(v.status).toBe("voided");
    expect(await code(h("caf_issue_void_v1", X.cashier1, { p_issue_id: m1.id, p_reason: "Cashier void" }))).toBe("42501");
    expect((await issue(X.cashier1, 1)).status).toBe("issued");
  });
  it("exceptions need a manager, a reason and a live window; suspension, expiry, closures and renewals; changes are audited", async () => {
    const ex = (actor: string, s: number, extra: Record<string, unknown> = {}) => h("caf_issue_meal_v1", actor, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(s), idempotency_key: key("ex"), kind: "exception", ...extra } });
    expect((await ex(X.cashier1, 4, { reason: "Forgot ID card" })).denied).toBe("exception_meal_needs_manager");
    expect((await events("security.exception_meal_needs_manager")).length).toBe(1);
    expect(await code(ex(X.manager, 4))).toBe("22023");
    const ok = await ex(X.manager, 4, { reason: "Forgot ID card, class teacher confirmed" });
    expect(ok).toMatchObject({ kind: "exception", approved_by: X.manager, issued_by: X.manager });
    expect((await ex(X.manager, 4, { reason: "Second helping approved" })).kind).toBe("exception");
    const susp = await h("caf_enrollment_change_v1", X.manager, { p_enrollment_id: enrol2.id, p: { status: "suspended", reason: "Fees under review", expected_version: enrol2.version } });
    expect(susp.status).toBe("suspended");
    expect(await code(h("caf_enrollment_change_v1", X.manager, { p_enrollment_id: enrol2.id, p: { status: "active", expected_version: enrol2.version } }))).toBe("P0409");
    expect(await code(h("caf_enrollment_change_v1", X.manager, { p_enrollment_id: enrol2.id, p: { status: "suspended" } }))).toBe("22023");
    expect(await code(h("caf_enrollment_change_v1", X.cashier1, { p_enrollment_id: enrol2.id, p: { status: "active" } }))).toBe("42501");
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(3) } })).reason).toBe("suspended");
    const back = await h("caf_enrollment_change_v1", X.manager, { p_enrollment_id: enrol2.id, p: { status: "active", charge_limit_paise: 25000 } });
    expect(back).toMatchObject({ status: "active", charge_limit_paise: 25000 });
    const hist = await events("enrollment.changed");
    expect(hist.map((e) => e.meta.to_status)).toEqual(expect.arrayContaining(["suspended", "active"]));
    expect(hist.find((e) => e.meta.to_limit_paise === 25000)!.meta.from_limit_paise).toBe(20000);
    await q(`update public.caf_meal_issues set status = 'voided' where tenant_id = '${A}' and student_id = '${stu(3)}'`);
    await h("caf_closure_set_v1", P.prin, { p_facility_id: F1.id, p_on: today, p_reason: "Unplanned closure today" });
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(3) } })).reason).toBe("closed_today");
    await h("caf_closure_remove_v1", P.prin, { p_facility_id: F1.id, p_on: today });
    const old = await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: dayPlan.id, subject_kind: "student", student_id: stu(5), valid_from: day(-20), valid_to: day(-5) } });
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(5) } })).reason).toBe("expired");
    expect((await h("caf_enrollment_change_v1", X.manager, { p_enrollment_id: old.id, p: { valid_to: day(20) } })).valid_to).toBe(day(20));
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(5) } })).ok).toBe(true);
    expect((await h("caf_student_meals_v1", X.g1, { p_student_id: stu(1) })).meals.length).toBeGreaterThan(0);
    expect(await code(h("caf_student_meals_v1", X.g2, { p_student_id: stu(1) }))).toBe("42501");
  });
  it("hostel mess workflow uses M31's roster contract; eligibility is read live, never from a cache, and fails honestly without M31", async () => {
    expect(await code(h("caf_hostel_mess_v1", X.cashier1, { p_facility_id: F1.id, p_hostel_id: hostelId, p_window_id: W.id }))).toBe("42501");
    await h("caf_staff_assign_v1", P.prin, { p_facility_id: F1.id, p_user_id: X.mess, p_role: "kitchen" });
    const w1 = await h("caf_hostel_mess_v1", X.mess, { p_facility_id: F1.id, p_hostel_id: hostelId, p_window_id: W.id });
    expect(w1.source).toBe("hst_mess_roster_v1"); expect(w1.boarders).toHaveLength(2);
    expect(w1.boarders.find((b: Any) => b.student_id === stu(1))).toMatchObject({ away: false, enrolled: true, served: true });
    expect(w1.boarders.find((b: Any) => b.student_id === stu(2))).toMatchObject({ enrolled: false, served: false });
    expect(Object.keys(w1.boarders[0]).sort()).toEqual(["away", "class_label", "enrolled", "room_no", "served", "student_id", "student_name"]);
    expect(await code(h("caf_hostel_mess_v1", X.mess, { p_facility_id: F2.id, p_hostel_id: hostelId, p_window_id: W.id }))).toBe("42501");
    expect(await code(h("caf_hostel_mess_v1", P.pB, { p_facility_id: F1.id, p_hostel_id: hostelId, p_window_id: W.id }, B))).toBe("P0404");
    await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: hostelPlan.id, subject_kind: "student", student_id: stu(2), hostel_id: hostelId, valid_from: day(-1), valid_to: day(30) } });
    const resident = async (s: number) => (await q<{ r: boolean }>(`select private.caf_hostel_resident('${A}', '${stu(s)}', '${hostelId}', '${today}'::date) r`))[0]!.r;
    const rosterAway = async (s: number) => (await h("hst_mess_roster_v1", X.mess, { p_hostel_id: hostelId, p_on: today })).boarders.find((b: Any) => b.student_id === stu(s)).away;
    expect([await resident(1), await resident(2)]).toEqual([!(await rosterAway(1)), !(await rosterAway(2))]);
    const lv = await h("hst_leave_request_v1", X.g1, { p: { student_id: stu(2), kind: "home", reason: "Family function at home", idempotency_key: key("lv"), ...win(24, 48) } });
    await h("hst_leave_decide_v1", P.prin, { p_leave_id: lv.id, p_approve: true });
    await q(`update public.hst_leaves set from_at = now() - interval '2 hours', to_at = now() + interval '30 hours' where tenant_id = '${A}' and id = '${lv.id}'`);
    expect(await rosterAway(2)).toBe(true); expect(await resident(2)).toBe(false);
    expect([await resident(1), await resident(2)]).toEqual([!(await rosterAway(1)), !(await rosterAway(2))]);
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(2) } })).reason).toBe("away");
    expect(await msg(h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(2), idempotency_key: key() } }))).toMatch(/not_eligible:away/);
    expect((await h("caf_hostel_mess_v1", X.mess, { p_facility_id: F1.id, p_hostel_id: hostelId, p_window_id: W.id })).summary.away).toBe(1);
    await q(`update public.hst_leaves set status = 'cancelled' where tenant_id = '${A}' and id = '${lv.id}'`);
    expect(await resident(2)).toBe(true);
    // M31 unavailable: eligibility fails closed, no student is invented as eligible
    await q(`alter table public.hst_allocations rename to hst_allocations_off`);
    try {
      expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(2) } })).reason).toBe("hostel_unavailable");
      expect(await msg(h("caf_issue_meal_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(2), idempotency_key: key() } }))).toMatch(/not_eligible:hostel_unavailable/);
    } finally { await q(`alter table public.hst_allocations_off rename to hst_allocations`); }
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(2) } })).ok).toBe(true);
    // a student who has checked out is no longer eligible, even with an active plan
    await q(`update public.hst_allocations set status = 'checked_out', check_out_at = now(), checked_out_by = '${P.prin}' where tenant_id = '${A}' and student_id = '${stu(2)}'`);
    expect((await h("caf_eligibility_v1", X.cashier1, { p_facility_id: F1.id, p: { window_id: W.id, subject_kind: "student", student_id: stu(2) } })).reason).toBe("not_resident");
  });
});

describe("6 point of sale: shifts, orders, tax, discount, payment states, void, refund, reconciliation", () => {
  let sh1: Any, sh2: Any, o1: Any, o2: Any;
  const line = (variant: string, qty: number) => ({ variant_id: variant, qty });
  const vid = async (item: Any, c: string) => (await q<{ id: string }>(`select id from public.caf_variants where tenant_id = '${A}' and item_id = '${item.id}' and code = '${c}'`))[0]!.id;
  const create = (actor: string, p: Record<string, unknown>) => h("caf_order_create_v1", actor, { p_facility_id: F1.id, p: { idempotency_key: key("ord"), customer_kind: "student", ...p } });
  it("one open shift per counter and per cashier; drawers are opened by the cashier with an idempotent request", async () => {
    const k = key("shift");
    sh1 = await h("caf_shift_open_v1", X.cashier1, { p_facility_id: F1.id, p: { counter_id: POS1.id, opening_cash_paise: 50000, idempotency_key: k } });
    expect(sh1).toMatchObject({ status: "open", opening_cash_paise: 50000, cashier_id: X.cashier1 });
    expect((await h("caf_shift_open_v1", X.cashier1, { p_facility_id: F1.id, p: { counter_id: POS1.id, opening_cash_paise: 50000, idempotency_key: k } })).replayed).toBe(true);
    expect(await code(h("caf_shift_open_v1", X.cashier2, { p_facility_id: F1.id, p: { counter_id: POS1.id, opening_cash_paise: 1000, idempotency_key: key() } }))).toBe("P0409");
    expect(await code(h("caf_shift_open_v1", X.cashier1, { p_facility_id: F1.id, p: { counter_id: POS2.id, opening_cash_paise: 1000, idempotency_key: key() } }))).toBe("P0409");
    expect(await code(h("caf_shift_open_v1", X.cashier2, { p_facility_id: F1.id, p: { counter_id: KIT.id, opening_cash_paise: 1000, idempotency_key: key() } }))).toBe("P0404");
    expect(await code(h("caf_shift_open_v1", X.kitchen, { p_facility_id: F1.id, p: { counter_id: POS2.id, opening_cash_paise: 1000, idempotency_key: key() } }))).toBe("42501");
    sh2 = await h("caf_shift_open_v1", X.manager, { p_facility_id: F1.id, p: { counter_id: POS2.id, opening_cash_paise: 10000, idempotency_key: key() } });
  });
  it("order totals: server prices, inclusive and exclusive tax, proportional discount, and the applied tax breakdown is stored", async () => {
    const reg = await vid(thali, "reg"), one = await vid(samosa, "one"), cup = await vid(tea, "cup"), bowl = await vid(soldout, "bowl");
    o1 = await create(X.cashier1, { counter_id: POS1.id, student_id: stu(1), lines: [line(reg, 2), line(one, 4)] });
    expect(o1).toMatchObject({ order_status: "draft", payment_status: "unpaid", subtotal_paise: 22000, discount_paise: 0, tax_paise: 762 + 720, total_paise: 22720 });
    expect(o1.tax_breakdown).toMatchObject({ inclusive_included: 762, exclusive_added: 720 });
    expect(o1.tax_breakdown.by_rate).toHaveLength(2);
    expect(o1.lines.find((l: Any) => l.item_name === "Samosa")).toMatchObject({ tax_paise: 720, line_total_paise: 6720, tax_inclusive: false });
    expect(o1.student_name).toBe("Synthetic 1");
    const dup = { idempotency_key: "dupkey-order-1", counter_id: POS1.id, customer_kind: "guest", guest_name: "Parent visitor", lines: [line(cup, 1)] };
    const first = await h("caf_order_create_v1", X.cashier1, { p_facility_id: F1.id, p: dup });
    const again = await h("caf_order_create_v1", X.cashier1, { p_facility_id: F1.id, p: dup });
    expect(again.id).toBe(first.id); expect(again.replayed).toBe(true);
    expect(await code(h("caf_order_create_v1", X.cashier2, { p_facility_id: F1.id, p: dup }))).toBe("P0409");
    expect(await q(`select 1 from public.caf_orders where tenant_id = '${A}' and idempotency_key = 'dupkey-order-1'`)).toHaveLength(1);
    await h("caf_order_cancel_v1", X.cashier1, { p_order_id: first.id, p_reason: "Not needed after all" });
    o2 = await create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 1), line(cup, 2)], discount_bps: 1000, discount_reason: "Staff child concession" });
    expect(o2).toMatchObject({ subtotal_paise: 10000, discount_paise: 1000, tax_paise: 343, total_paise: 9000, discount_by: X.cashier1 });
    expect(o2.tax_breakdown.inclusive_included).toBe(343);
    expect((await create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 1), line(cup, 2)], discount_bps: 2000, discount_reason: "Too generous" })).denied).toBe("discount_over_limit");
    expect((await events("security.discount_over_limit")).length).toBe(1);
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 1)], discount_paise: 100 }))).toBe("22023");
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 1)], discount_paise: 90000, discount_reason: "Larger than bill" }))).toBe("22023");
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 1)], discount_paise: 10, discount_bps: 10, discount_reason: "Both given" }))).toBe("22023");
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 0)] }))).toBe("22023");
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [] }))).toBe("22023");
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(id("9", 7), 1)] }))).toBe("P0404");
    expect(await msg(create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(bowl, 1)] }))).toMatch(/sold_out/);
    expect(await code(create(X.cashier1, { counter_id: POS1.id, student_id: stu(13), lines: [line(cup, 1)] }))).toBe("42501");
    expect(await code(create(X.cashier2, { counter_id: POS1.id, student_id: stu(3), lines: [line(cup, 1)] }))).toBe("P0409");
    expect(await code(create(X.kitchen, { counter_id: POS1.id, student_id: stu(3), lines: [line(cup, 1)] }))).toBe("42501");
    const mgr = await create(X.manager, { counter_id: POS2.id, student_id: stu(3), lines: [line(reg, 1), line(cup, 2)], discount_bps: 2000, discount_reason: "Scholarship day, approved by head" });
    expect(mgr).toMatchObject({ discount_paise: 2000, discount_by: X.manager, total_paise: 8000 });
    await h("caf_order_cancel_v1", X.manager, { p_order_id: mgr.id, p_reason: "Test order not needed" });
  });
  it("confirmation and payment are separate, idempotent states; cash, manual UPI and student charge", async () => {
    const k = key("cf");
    expect(await code(h("caf_order_pay_v1", X.cashier1, { p_order_id: o1.id, p: { payment_method: "cash", tendered_paise: 30000 } }))).toBe("P0409");
    const c1 = await h("caf_order_confirm_v1", X.cashier1, { p_order_id: o1.id, p_confirm_key: k });
    expect(c1).toMatchObject({ order_status: "confirmed", payment_status: "unpaid" });
    expect((await h("caf_order_confirm_v1", X.cashier1, { p_order_id: o1.id, p_confirm_key: k })).replayed).toBe(true);
    expect(await code(h("caf_order_confirm_v1", X.cashier2, { p_order_id: o1.id, p_confirm_key: key() }))).toBe("42501");
    expect(await code(h("caf_order_pay_v1", X.cashier1, { p_order_id: o1.id, p: { payment_method: "cash", tendered_paise: 100 } }))).toBe("22023");
    expect(await code(h("caf_order_pay_v1", X.cashier1, { p_order_id: o1.id, p: { payment_method: "bitcoin" } }))).toBe("22023");
    const paid = await h("caf_order_pay_v1", X.cashier1, { p_order_id: o1.id, p: { payment_method: "cash", tendered_paise: 25000 } });
    expect(paid).toMatchObject({ payment_status: "paid", payment_method: "cash", tendered_paise: 25000, change_paise: 2280, payment_verified: true });
    expect((await h("caf_order_pay_v1", X.cashier1, { p_order_id: o1.id, p: { payment_method: "cash", tendered_paise: 25000 } })).replayed).toBe(true);
    expect(await code(h("caf_order_pay_v1", X.cashier1, { p_order_id: o1.id, p: { payment_method: "upi_manual", payment_reference: "UPI12345678" } }))).toBe("P0409");
    expect(await code(h("caf_order_cancel_v1", X.cashier1, { p_order_id: o1.id, p_reason: "Changed my mind" }))).toBe("P0409");
    expect(await code(h("caf_order_checkout_v1", X.cashier1, { p_order_id: o2.id, p: { confirm_key: key(), payment_method: "upi_manual", payment_reference: "ab" } }))).toBe("22023");
    const ck = key("ck");
    const upi = await h("caf_order_checkout_v1", X.cashier1, { p_order_id: o2.id, p: { confirm_key: ck, payment_method: "upi_manual", payment_reference: "UPI98765432" } });
    expect(upi).toMatchObject({ order_status: "confirmed", payment_status: "paid", payment_method: "upi_manual", payment_verified: false, payment_reference: "UPI98765432" });
    expect((await h("caf_order_checkout_v1", X.cashier1, { p_order_id: o2.id, p: { confirm_key: ck, payment_method: "upi_manual", payment_reference: "UPI98765432" } })).replayed).toBe(true);
    expect(await code(h("caf_order_checkout_v1", X.cashier1, { p_order_id: o2.id, p: { confirm_key: ck, payment_method: "cash", tendered_paise: 99999 } }))).toBe("P0409");
    const cup = await vid(tea, "cup"), reg = await vid(thali, "reg");
    const ch1 = await create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 1), line(cup, 2)] });
    expect(await h("caf_order_checkout_v1", X.cashier1, { p_order_id: ch1.id, p: { confirm_key: key(), payment_method: "student_charge" } })).toMatchObject({ payment_status: "charged", charge_state: "pending_billing", total_paise: 10000 });
    const ch2 = await create(X.cashier1, { counter_id: POS1.id, student_id: stu(3), lines: [line(reg, 3), line(cup, 2)] });
    expect(await msg(h("caf_order_checkout_v1", X.cashier1, { p_order_id: ch2.id, p: { confirm_key: key(), payment_method: "student_charge" } }))).toMatch(/charge_limit_exceeded/);
    expect((await h("caf_order_get_v1", X.cashier1, { p_order_id: ch2.id })).order_status).toBe("draft");
    await h("caf_order_cancel_v1", X.cashier1, { p_order_id: ch2.id, p_reason: "Over the limit, customer left" });
    expect((await h("caf_order_get_v1", X.cashier1, { p_order_id: ch2.id })).order_status).toBe("cancelled");
    const noPlan = await create(X.cashier1, { counter_id: POS1.id, student_id: stu(4), lines: [line(cup, 1)] });
    expect(await msg(h("caf_order_checkout_v1", X.cashier1, { p_order_id: noPlan.id, p: { confirm_key: key(), payment_method: "student_charge" } }))).toMatch(/charge_not_allowed/);
    await h("caf_order_cancel_v1", X.cashier1, { p_order_id: noPlan.id, p_reason: "Customer left without paying" });
    const guest = await create(X.cashier1, { counter_id: POS1.id, customer_kind: "guest", guest_name: "Parent visitor", lines: [line(cup, 1)] });
    expect(await code(h("caf_order_checkout_v1", X.cashier1, { p_order_id: guest.id, p: { confirm_key: key(), payment_method: "student_charge" } }))).toBe("22023");
    await h("caf_order_cancel_v1", X.cashier1, { p_order_id: guest.id, p_reason: "Customer left without paying" });
    const staffOrder = await create(X.cashier1, { counter_id: POS1.id, customer_kind: "staff", staff_user_id: X.staff1, lines: [line(cup, 1)] });
    expect((await h("caf_order_checkout_v1", X.cashier1, { p_order_id: staffOrder.id, p: { confirm_key: key(), payment_method: "cash", tendered_paise: 1000 } })).payment_status).toBe("paid");
  });
  it("amounts of a confirmed order can never change; a void needs a manager other than the cashier, on the open shift", async () => {
    expect(await code(q(`update public.caf_orders set total_paise = 1 where tenant_id = '${A}' and id = '${o1.id}'`))).not.toBe("");
    expect(await code(q(`delete from public.caf_order_lines where tenant_id = '${A}' and order_id = '${o1.id}'`))).not.toBe("");
    const cup = await vid(tea, "cup");
    const v1 = await create(X.cashier1, { counter_id: POS1.id, customer_kind: "guest", guest_name: "Void test guest", lines: [line(cup, 3)] });
    await h("caf_order_checkout_v1", X.cashier1, { p_order_id: v1.id, p: { confirm_key: key(), payment_method: "cash", tendered_paise: 3000 } });
    expect((await h("caf_order_void_v1", X.cashier1, { p_order_id: v1.id, p_reason: "Cashier wants to void their own sale" })).denied).toBe("void_needs_manager");
    expect(await code(h("caf_order_void_v1", X.kitchen, { p_order_id: v1.id, p_reason: "Kitchen void" }))).toBe("42501");
    expect(await code(h("caf_order_void_v1", P.teacher, { p_order_id: v1.id, p_reason: "Teacher void" }))).toBe("42501");
    expect(await code(h("caf_order_void_v1", X.manager, { p_order_id: v1.id, p_reason: "x" }))).toBe("22023");
    const voided = await h("caf_order_void_v1", X.manager, { p_order_id: v1.id, p_reason: "Wrong item rung up, customer present" });
    expect(voided).toMatchObject({ order_status: "voided", voided_by: X.manager, payment_status: "refunded" });
    expect((await h("caf_order_void_v1", X.manager, { p_order_id: v1.id, p_reason: "Second void call" })).order_status).toBe("voided");
    const mine = await create(X.manager, { counter_id: POS2.id, customer_kind: "guest", guest_name: "Manager sale guest", lines: [line(cup, 1)] });
    await h("caf_order_checkout_v1", X.manager, { p_order_id: mine.id, p: { confirm_key: key(), payment_method: "cash", tendered_paise: 1000 } });
    expect((await h("caf_order_void_v1", X.manager, { p_order_id: mine.id, p_reason: "Manager voids own sale" })).denied).toBe("self_decision");
    expect((await h("caf_order_void_v1", P.prin2, { p_order_id: mine.id, p_reason: "Second person voids it" })).order_status).toBe("voided");
    expect((await events("security.self_decision")).length).toBeGreaterThanOrEqual(1);
  });
  it("refunds: request, a different manager approves, completion pays out of an open drawer; separation of duties at every step", async () => {
    const rk = key("rf");
    const r1 = await h("caf_refund_request_v1", X.cashier2, { p_order_id: o1.id, p: { amount_paise: 3000, reason: "Customer returned two samosas", idempotency_key: rk } });
    expect(r1).toMatchObject({ status: "requested", requested_by: X.cashier2 });
    expect((await h("caf_refund_request_v1", X.cashier2, { p_order_id: o1.id, p: { amount_paise: 3000, reason: "Customer returned two samosas", idempotency_key: rk } })).replayed).toBe(true);
    expect((await h("caf_order_get_v1", X.manager, { p_order_id: o1.id })).payment_status).toBe("refund_pending");
    expect(await code(h("caf_refund_request_v1", X.cashier2, { p_order_id: o1.id, p: { amount_paise: 99999, reason: "Larger than the bill", idempotency_key: key() } }))).toBe("22023");
    expect(await code(h("caf_refund_request_v1", X.kitchen, { p_order_id: o1.id, p: { amount_paise: 100, reason: "Kitchen refund", idempotency_key: key() } }))).toBe("42501");
    expect(await code(h("caf_refund_decide_v1", X.cashier1, { p_refund_id: r1.id, p_approve: true }))).toBe("42501");
    const own = await h("caf_refund_request_v1", X.manager, { p_order_id: o2.id, p: { amount_paise: 500, reason: "Manager asks for a refund", idempotency_key: key() } });
    expect((await h("caf_refund_decide_v1", X.manager, { p_refund_id: own.id, p_approve: true })).denied).toBe("self_decision");
    await h("caf_refund_decide_v1", P.prin2, { p_refund_id: own.id, p_approve: false, p_note: "Not needed" });
    expect(await code(h("caf_refund_complete_v1", X.cashier1, { p_refund_id: r1.id }))).toBe("P0409");
    const dec = await h("caf_refund_decide_v1", X.manager, { p_refund_id: r1.id, p_approve: true, p_note: "Seen the samosas" });
    expect(dec).toMatchObject({ status: "approved", decided_by: X.manager });
    expect(await code(h("caf_refund_complete_v1", X.cashier2, { p_refund_id: r1.id }))).toBe("P0409");
    const done = await h("caf_refund_complete_v1", X.cashier1, { p_refund_id: r1.id });
    expect(done).toMatchObject({ status: "completed", completed_shift_id: sh1.id });
    expect(await h("caf_order_get_v1", X.manager, { p_order_id: o1.id })).toMatchObject({ payment_status: "partially_refunded", refunded_paise: 3000 });
    expect((await h("caf_refund_complete_v1", X.cashier1, { p_refund_id: r1.id })).status).toBe("completed");
    const r2 = await h("caf_refund_request_v1", X.cashier1, { p_order_id: o1.id, p: { amount_paise: 1000, reason: "Customer changed their mind", idempotency_key: key() } });
    expect(await code(h("caf_refund_decide_v1", X.cashier1, { p_refund_id: r2.id, p_approve: true }))).toBe("42501");
    expect((await h("caf_refund_decide_v1", X.manager, { p_refund_id: r2.id, p_approve: false, p_note: "Not valid" })).status).toBe("rejected");
    expect((await h("caf_order_get_v1", X.manager, { p_order_id: o1.id })).payment_status).toBe("partially_refunded");
    expect(await code(h("caf_refund_complete_v1", X.cashier1, { p_refund_id: r2.id }))).toBe("P0409");
    const up = await h("caf_refund_request_v1", X.cashier1, { p_order_id: o2.id, p: { amount_paise: 2000, reason: "Wrong order paid by UPI", idempotency_key: key() } });
    await h("caf_refund_decide_v1", P.prin2, { p_refund_id: up.id, p_approve: true });
    expect(await code(h("caf_refund_complete_v1", X.cashier1, { p_refund_id: up.id }))).toBe("22023");
    expect((await h("caf_refund_complete_v1", X.cashier1, { p_refund_id: up.id, p_payout_reference: "UPIREF9999" })).payout_reference).toBe("UPIREF9999");
    expect(await code(h("caf_order_void_v1", X.manager, { p_order_id: o1.id, p_reason: "Void after a refund" }))).toBe("P0409");
    const list = await h("caf_refunds_v1", X.manager, { p_facility_id: F1.id });
    expect(list.length).toBe(4); expect((await h("caf_refunds_v1", X.cashier2, { p_facility_id: F1.id })).length).toBe(1);
    expect(await code(h("caf_refunds_v1", X.kitchen, { p_facility_id: F1.id }))).toBe("42501");
  });
  it("shift reconciliation: expected cash, variance needs a note, a manager other than the cashier reviews", async () => {
    const fig = (await h("caf_shift_get_v1", X.cashier1, { p_shift_id: sh1.id })).figures;
    const cashSales = Number((await q<{ s: string }>(`select coalesce(sum(total_paise), 0) s from public.caf_orders where tenant_id = '${A}' and shift_id = '${sh1.id}' and order_status = 'confirmed' and payment_method = 'cash' and payment_status <> 'unpaid'`))[0]!.s);
    expect(fig).toMatchObject({ opening_cash_paise: 50000, cash_sales_paise: cashSales, cash_refunds_paise: 3000, expected_cash_paise: 50000 + cashSales - 3000 });
    expect(fig.orders_voided).toBe(1); expect(fig.upi_manual_sales_paise).toBe(9000); expect(fig.student_charge_sales_paise).toBe(10000);
    const cup = await vid(tea, "cup");
    const stuck = await create(X.cashier1, { counter_id: POS1.id, customer_kind: "guest", guest_name: "Unpaid guest", lines: [line(cup, 1)] });
    await h("caf_order_confirm_v1", X.cashier1, { p_order_id: stuck.id, p_confirm_key: key() });
    expect(await code(h("caf_shift_close_v1", X.cashier1, { p_shift_id: sh1.id, p_counted_cash_paise: fig.expected_cash_paise }))).toBe("P0409");
    await h("caf_order_cancel_v1", X.cashier1, { p_order_id: stuck.id, p_reason: "Customer walked away" });
    const draft = await create(X.cashier1, { counter_id: POS1.id, customer_kind: "guest", guest_name: "Draft guest", lines: [line(cup, 1)] });
    expect(await code(h("caf_shift_close_v1", X.cashier2, { p_shift_id: sh1.id, p_counted_cash_paise: 0 }))).toBe("42501");
    expect(await code(h("caf_shift_close_v1", X.cashier1, { p_shift_id: sh1.id, p_counted_cash_paise: fig.expected_cash_paise - 500 }))).toBe("22023");
    const closed = await h("caf_shift_close_v1", X.cashier1, { p_shift_id: sh1.id, p_counted_cash_paise: fig.expected_cash_paise - 500, p_note: "Short by five rupees, change given in error" });
    expect(closed).toMatchObject({ status: "closed", variance_paise: -500, expected_cash_paise: fig.expected_cash_paise, counted_cash_paise: fig.expected_cash_paise - 500 });
    expect((await h("caf_order_get_v1", X.manager, { p_order_id: draft.id })).order_status).toBe("cancelled");
    expect(await code(h("caf_shift_close_v1", X.cashier1, { p_shift_id: sh1.id, p_counted_cash_paise: 1 }))).toBe("P0409");
    expect(await code(h("caf_order_create_v1", X.cashier1, { p_facility_id: F1.id, p: { idempotency_key: key(), counter_id: POS1.id, customer_kind: "guest", guest_name: "No shift", lines: [line(cup, 1)] } }))).toBe("P0409");
    expect(await code(h("caf_shift_review_v1", X.cashier1, { p_shift_id: sh1.id }))).toBe("42501");
    expect(await code(h("caf_shift_review_v1", X.manager, { p_shift_id: sh2.id }))).toBe("P0409");
    expect((await h("caf_shift_review_v1", X.manager, { p_shift_id: sh1.id, p_note: "Variance explained" })).reviewed_by).toBe(X.manager);
    const f2 = (await h("caf_shift_get_v1", X.manager, { p_shift_id: sh2.id })).figures;
    await h("caf_shift_close_v1", X.manager, { p_shift_id: sh2.id, p_counted_cash_paise: f2.expected_cash_paise });
    expect((await h("caf_shift_review_v1", X.manager, { p_shift_id: sh2.id })).denied).toBe("self_decision");
    expect((await h("caf_shift_review_v1", P.prin2, { p_shift_id: sh2.id })).reviewed_by).toBe(P.prin2);
    expect(await code(h("caf_shift_get_v1", X.cashier2, { p_shift_id: sh1.id }))).toBe("42501");
    expect((await h("caf_shifts_v1", X.cashier1, { p_facility_id: F1.id, p_from: today })).length).toBe(1);
    expect((await h("caf_shifts_v1", X.manager, { p_facility_id: F1.id, p_from: today })).length).toBe(2);
    expect(await code(h("caf_shifts_v1", X.kitchen, { p_facility_id: F1.id, p_from: today }))).toBe("42501");
  });
  it("receipts and order lists carry no private student data and respect who made the sale", async () => {
    const r = await h("caf_receipt_v1", X.cashier1, { p_order_id: o1.id });
    expect(r.customer).toBe("Student"); expect(JSON.stringify(r)).not.toMatch(/Synthetic|student_id|created_by|[0-9a-f]{8}-[0-9a-f]{4}-4/);
    expect(r).toMatchObject({ order_no: o1.order_no, total_paise: 22720, refunded_paise: 3000 }); expect(r.footer).toMatch(/not independently verified/);
    expect((await h("caf_receipt_v1", X.cashier1, { p_order_id: o2.id })).payment_verified).toBe(false);
    expect(await code(h("caf_receipt_v1", X.cashier2, { p_order_id: o1.id }))).toBe("42501");
    expect(await code(h("caf_receipt_v1", X.kitchen, { p_order_id: o1.id }))).toBe("42501");
    expect(await code(h("caf_receipt_v1", P.pB, { p_order_id: o1.id }, B))).toBe("P0404");
    const mine = await h("caf_orders_v1", X.cashier1, { p_facility_id: F1.id, p_from: today });
    expect(mine.every((o: Any) => o.created_by === X.cashier1)).toBe(true);
    expect(await h("caf_orders_v1", X.cashier2, { p_facility_id: F1.id, p_from: today })).toEqual([]);
    expect((await h("caf_orders_v1", X.manager, { p_facility_id: F1.id, p_from: today })).length).toBeGreaterThan(mine.length);
    const rep = await h("caf_orders_v1", P.acct, { p_facility_id: F1.id, p_from: today });
    expect(rep.length).toBeGreaterThan(0); expect(JSON.stringify(rep)).not.toContain("Synthetic");
    expect(await code(h("caf_orders_v1", P.teacher, { p_facility_id: F1.id, p_from: today }))).toBe("42501");
  });
});

describe("7 billing: plan invoices (M11) and charges to student accounts", () => {
  it("a plan with a fee structure issues one idempotent M11 invoice per student, or is marked blocked, never lost", async () => {
    const fs = (await q<{ id: string }>(`insert into public.fee_structures (tenant_id, name, academic_year, components, total_paise) values ('${A}', 'Mess fee', '2026-27', '[{"name":"Mess","amount_paise":300000}]'::jsonb, 300000) returning id`))[0]!.id;
    const plan = await h("caf_plan_save_v1", X.manager, { p_facility_id: F1.id, p: { code: "prepaid_term", name: "Prepaid term meals", kind: "day_scholar", window_ids: [W.id], fee_structure_id: fs } });
    const e = await h("caf_enroll_v1", X.manager, { p_facility_id: F1.id, p: { plan_id: plan.id, subject_kind: "student", student_id: stu(6), valid_from: day(0), valid_to: day(90) } });
    expect(["billed", "blocked"]).toContain(e.billing_state);
    if (e.billing_state === "billed") {
      expect(await q(`select 1 from public.student_invoices where tenant_id = '${A}' and id = '${e.invoice_id}'`)).toHaveLength(1);
      expect((await h("caf_enrollment_bill_v1", P.acct, { p_enrollment_id: e.id })).invoice_id).toBe(e.invoice_id);
    } else {
      expect(e.invoice_id).toBeNull();
      expect(await code(h("caf_enrollment_bill_v1", X.cashier1, { p_enrollment_id: e.id }))).toBe("42501");
    }
    expect((await h("caf_enrollment_bill_v1", P.acct, { p_enrollment_id: e.id })).billing_state).toMatch(/billed|blocked/);
  });
  it("charges to student accounts are listed for finance and settled only against that student's own M11 invoice", async () => {
    expect(await code(h("caf_charges_v1", X.cashier1, { p_facility_id: F1.id }))).toBe("42501");
    const list = await h("caf_charges_v1", P.acct, { p_facility_id: F1.id });
    expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ student_id: stu(3), outstanding_paise: 10000 });
    const inv = (await q<{ id: string }>(`select id from public.student_invoices where tenant_id = '${A}' and student_id = '${stu(3)}' limit 1`))[0]!.id;
    const otherInv = (await q<{ id: string }>(`select id from public.student_invoices where tenant_id = '${A}' and student_id = '${stu(7)}' limit 1`))[0]!.id;
    expect(await code(h("caf_charge_settle_v1", P.acct, { p_facility_id: F1.id, p: { student_id: stu(3), invoice_id: otherInv } }))).toBe("P0404");
    expect(await code(h("caf_charge_settle_v1", X.cashier1, { p_facility_id: F1.id, p: { student_id: stu(3), invoice_id: inv } }))).toBe("42501");
    expect((await h("caf_charge_settle_v1", P.acct, { p_facility_id: F1.id, p: { student_id: stu(3), invoice_id: inv } })).orders_settled).toBe(1);
    expect(await h("caf_charges_v1", P.acct, { p_facility_id: F1.id })).toEqual([]);
  });
});

describe("8 reports: scoped, no student data, no invented figures", () => {
  const rep = (actor: string, report: string, extra: Record<string, unknown> = {}, fac: string | null = null) => h("caf_report_v1", actor, { p_report: report, p_facility_id: fac, p_from: today, p_to: today, ...extra });
  it("sales by day, method, counter, window, campus and month; popular items; refunds net out", async () => {
    const expected = Number((await q<{ s: string }>(`select sum(total_paise) s from public.caf_orders where tenant_id = '${A}' and order_status = 'confirmed' and payment_status <> 'unpaid'`))[0]!.s);
    const byDay = await rep(X.manager, "sales", {}, F1.id);
    expect(byDay.rows).toHaveLength(1); expect(byDay.rows[0].sales_paise).toBe(expected); expect(byDay.rows[0].refunds_paise).toBe(5000); expect(byDay.rows[0].net_paise).toBe(expected - 5000);
    const byMethod = await rep(P.acct, "sales", { p_group: "method" }, F1.id);
    expect(byMethod.rows.map((r: Any) => r.group).sort()).toEqual(["cash", "student_charge", "upi_manual"]);
    expect((await rep(X.auditor, "sales", { p_group: "counter" }, F1.id)).rows.map((r: Any) => r.group).sort()).toEqual(["POS1"]);
    expect((await rep(X.manager, "sales", { p_group: "window" }, F1.id)).rows.map((r: Any) => r.group)).toEqual(["allday"]);
    expect((await rep(P.prin, "sales", { p_group: "campus" })).rows.map((r: Any) => r.group)).toEqual([C.main]);
    expect((await rep(P.prin, "sales", { p_group: "month", p_from: day(-30), p_to: day(0) }, F1.id)).rows.length).toBeGreaterThanOrEqual(1);
    const pop = await rep(X.manager, "popular_items", {}, F1.id);
    expect(pop.rows.map((r: Any) => r.item)).toEqual(expect.arrayContaining(["Veg Thali Special", "Tea"])); expect(pop.rows[0].qty).toBeGreaterThanOrEqual(pop.rows[1].qty);
    expect(JSON.stringify(byDay) + JSON.stringify(pop)).not.toMatch(/Synthetic|student/);
  });
  it("entitlement use, hostel mess consumption, customer mix, production, waste, ingredient use, food cost, shifts, refunds and voids, campus performance", async () => {
    const ent = await rep(X.manager, "entitlement_utilisation", {}, F1.id);
    expect(ent.rows.find((r: Any) => r.plan === "hostel_full").meals_issued).toBeGreaterThanOrEqual(1);
    expect(ent.rows.find((r: Any) => r.plan === "day_lunch")).toMatchObject({ exception_meals: expect.any(Number) });
    expect((await rep(X.manager, "hostel_mess", {}, F1.id)).rows[0]).toMatchObject({ window: "allday", hostel_id: hostelId });
    const mix = await rep(X.manager, "customer_mix", {}, F1.id);
    expect(mix.rows.orders.student).toBeGreaterThan(0); expect(mix.rows.meals).toMatchObject({ student: expect.any(Number), guest: 1, staff: 1 });
    const prod = await rep(X.manager, "production", {}, F1.id);
    expect(prod.rows[0]).toMatchObject({ item: "Veg Thali Special", planned: 100, produced: 98, served: 90, leftover: 4, wasted: 4, ingredient_cost_paise: Math.round(11.5 * 6000) + 60000 });
    expect(prod.rows[0].ingredients_required_vs_consumed.find((i: Any) => i.ingredient === "Rice")).toMatchObject({ required: 12, consumed: 11.5 });
    const waste = await rep(X.manager, "waste", {}, F1.id);
    expect(waste.rows.total_cost_paise).toBeGreaterThan(0); expect(waste.rows.by_reason.map((r: Any) => r.reason).sort()).toEqual(["overproduction", "plate_waste"]);
    expect((await rep(X.manager, "ingredient_consumption", {}, F1.id)).rows.find((r: Any) => r.ingredient === "Rice").consumed_qty).toBe(11.5);
    const fc = (await rep(X.manager, "food_cost_margin", {}, F1.id)).rows;
    expect(fc.find((r: Any) => r.item === "Veg Thali Special").recipe_cost_per_serving_paise).toBeNull();
    expect(fc.find((r: Any) => r.item === "Tea")).toMatchObject({ recipe_cost_per_serving_paise: null, estimated_margin_paise: null });
    expect((await rep(X.manager, "shifts", {}, F1.id)).rows).toHaveLength(2);
    const rv = (await rep(X.manager, "refunds_voids", {}, F1.id)).rows;
    expect(rv.refunds).toHaveLength(4); expect(rv.voids).toHaveLength(2);
    const cp = (await rep(P.prin, "campus_performance")).rows;
    expect(cp.map((r: Any) => r.facility).sort()).toEqual(["CAF2", "MESS1"]); expect(cp.find((r: Any) => r.facility === "MESS1").cash_variance_paise).toBe(-500);
    expect(await code(rep(X.manager, "made_up", {}, F1.id))).toBe("22023");
    expect(await code(h("caf_report_v1", X.manager, { p_report: "sales", p_facility_id: F1.id, p_from: day(-200), p_to: today }))).toBe("22023");
  });
  it("permissions and campus scope: cashiers and kitchen see no reports; a campus administrator only their campus; other schools nothing", async () => {
    for (const u of [X.cashier1, X.kitchen, X.invop, P.teacher]) expect(await code(rep(u, "sales", {}, F1.id))).toBe("42501");
    expect(await code(rep(P.north, "sales", {}))).toBe("42501");
    expect(await code(rep(P.campusMain, "sales", {}, F2.id))).toBe("42501");
    expect((await rep(P.campusMain, "campus_performance")).rows.map((r: Any) => r.facility)).toEqual(["MESS1"]);
    expect(await code(rep(P.pB, "sales", {}, F1.id))).toBe("42501");
    expect(await code(h("caf_report_v1", P.pB, { p_report: "sales", p_facility_id: F1.id, p_from: today }, B))).toBe("P0404");
    expect(await code(h("caf_report_v1", P.pB, { p_report: "sales", p_facility_id: null, p_from: today }, B))).toBe("42501");
    const dash = await h("caf_dashboard_v1", X.cashier1, { p_facility_id: F1.id });
    expect(dash.sales_today).toBeNull(); expect(dash.pending_refunds).toBeNull(); expect(dash.productions_today).toBeNull();
    const dm = await h("caf_dashboard_v1", X.manager, { p_facility_id: F1.id });
    expect(dm.sales_today.orders).toBeGreaterThan(0); expect(dm.menu_today).toBeDefined();
  });
});

describe("9 audit, notices, documents, the sweep and database boundaries", () => {
  it("the audit trail is readable by auditors, immutable, and never holds student names or contact details", async () => {
    const a = await h("caf_audit_v1", X.auditor, { p_facility_id: F1.id, p_from: today });
    expect(a.length).toBeGreaterThan(30); expect(a.map((e: Any) => e.action)).toEqual(expect.arrayContaining(["order.created", "refund.completed", "item.price_changed", "shift.closed", "production.started"]));
    expect((await h("caf_audit_v1", X.auditor, { p_facility_id: F1.id, p_from: today, p_action_prefix: "refund." })).every((e: Any) => e.action.startsWith("refund."))).toBe(true);
    expect(await code(h("caf_audit_v1", X.cashier1, { p_facility_id: F1.id, p_from: today }))).toBe("42501");
    const all = (await q<{ t: string }>(`select string_agg(meta::text || coalesce(action, ''), ' ') t from public.caf_events where tenant_id = '${A}'`))[0]!.t;
    expect(all).not.toMatch(/Synthetic|Guardian|\+9198|Examiner|Parent visitor|Void test/);
    expect(await code(q(`update public.caf_events set action = 'x.y.z' where tenant_id = '${A}'`))).not.toBe("");
    expect(await code(q(`delete from public.caf_events where tenant_id = '${A}'`))).not.toBe("");
    expect(await code(q(`truncate public.caf_events`))).not.toBe("");
  });
  it("notices go through M18 (in-app notice and a domain event), once per key, to the right people only", async () => {
    const k = key("notice");
    const body = { kind: "service_change", audience: "enrolled", title: "Lunch moved", body: "Lunch is served from the second hall tomorrow.", idempotency_key: k };
    const n = await h("caf_announce_v1", X.manager, { p_facility_id: F1.id, p: body });
    expect(n.recipients).toBeGreaterThanOrEqual(2);
    expect((await h("caf_announce_v1", X.manager, { p_facility_id: F1.id, p: body })).replayed).toBe(true);
    expect(await q(`select 1 from public.in_app_notifications where tenant_id = '${A}' and user_id = '${X.g1}' and title = 'Lunch moved'`)).toHaveLength(1);
    expect(await q(`select 1 from public.in_app_notifications where tenant_id = '${A}' and user_id = '${X.g2}' and title = 'Lunch moved'`)).toHaveLength(1);
    expect(await q(`select 1 from public.domain_events where tenant_id = '${A}' and event_type = 'cafeteria.service_change'`)).toHaveLength(1);
    expect((await h("caf_announce_v1", X.manager, { p_facility_id: F1.id, p: { kind: "menu", audience: "staff", title: "Menu posted", body: "Next week's menu is posted.", idempotency_key: key("notice") } })).recipients).toBeGreaterThanOrEqual(5);
    expect(await code(h("caf_announce_v1", X.cashier1, { p_facility_id: F1.id, p: { kind: "menu", audience: "staff", title: "Cashier notice", body: "Not allowed here.", idempotency_key: key("notice") } }))).toBe("42501");
    expect(await code(h("caf_announce_v1", X.manager, { p_facility_id: F1.id, p: { kind: "spam", audience: "staff", title: "Bad kind", body: "Bad kind of notice.", idempotency_key: key("notice") } }))).toBe("22023");
  });
  it("licences and food-safety documents are linked from the document vault, not copied; medical and identity papers are refused", async () => {
    const doc = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ('${A}', 'FSSAI licence 2026', 'legal', '${P.prin}') returning id`))[0]!.id;
    const med = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ('${A}', 'A medical paper', 'medical', '${P.prin}') returning id`))[0]!.id;
    const l = await h("caf_document_link_v1", X.manager, { p_facility_id: F1.id, p: { document_id: doc, kind: "licence", valid_until: day(20) } });
    expect(l.kind).toBe("licence");
    expect(await code(h("caf_document_link_v1", X.manager, { p_facility_id: F1.id, p: { document_id: med, kind: "other" } }))).toBe("P0404");
    expect(await code(h("caf_document_link_v1", X.manager, { p_facility_id: F1.id, p: { document_id: id("9", 5), kind: "licence" } }))).toBe("P0404");
    expect(await code(h("caf_document_link_v1", X.cashier1, { p_facility_id: F1.id, p: { document_id: doc, kind: "licence" } }))).toBe("42501");
    const docs = await h("caf_documents_v1", X.cashier1, { p_facility_id: F1.id });
    expect(docs[0]).toMatchObject({ title: "FSSAI licence 2026", expiring_30_days: true, expired: false });
    expect((await h("caf_dashboard_v1", P.prin, { p_facility_id: F1.id })).documents_expiring_30_days).toBe(1);
    expect((await h("caf_document_unlink_v1", X.manager, { p_facility_id: F1.id, p_document_id: doc })).removed).toBe(1);
  });
  it("the sweep expires finished enrolments and tells the family once", async () => {
    await q(`update public.caf_enrollments set valid_to = current_date - 2, valid_from = current_date - 40 where tenant_id = '${A}' and student_id = '${stu(4)}'`);
    const r = await svc("caf_sweep_v1");
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect((await q<{ status: string }>(`select status from public.caf_enrollments where tenant_id = '${A}' and student_id = '${stu(4)}'`))[0]!.status).toBe("expired");
    expect((await svc("caf_sweep_v1")).expired).toBe(0);
    expect((await q(`select 1 from public.in_app_notifications where tenant_id = '${A}' and user_id = '${X.g2}' and title = 'Meal plan ended'`)).length).toBe(1);
  });
  it("database boundaries: forced RLS everywhere, nothing granted to the app roles, no function open to them, M22 never read, and every tenant row is isolated", async () => {
    const tabs = await q<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(`select relname, relforcerowsecurity, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname like 'caf\\_%' and relkind = 'r'`);
    expect(tabs).toHaveLength(24); expect(tabs.every((t) => t.relforcerowsecurity && t.relrowsecurity)).toBe(true);
    for (const role of ["anon", "authenticated"]) {
      for (const t of tabs) {
        await db.exec(`set role ${role}`);
        try { expect(await code(q(`select * from public.${t.relname} limit 1`))).toMatch(/42501|permission/i); } finally { await db.exec(`reset role`); }
      }
    }
    const open = await q<{ n: string }>(`select p.oid::regprocedure::text n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'private') and p.proname like 'caf\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))`);
    expect(open).toEqual([]);
    const fns = await q<{ n: string }>(`select p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'caf\\_%' and not p.prosecdef`);
    expect(fns).toEqual([]);
    const med = await q<{ n: string }>(`select p.proname n from pg_proc p where p.proname like 'caf\\_%' and p.prosrc ~* 'med_conditions|private\\.med_|public\\.med_'`);
    expect(med).toEqual([]);
    expect(await q(`select 1 from public.caf_orders where tenant_id <> '${A}'`)).toHaveLength(0);
    expect(await code(h("caf_plans_v1", P.pB, { p_facility_id: F1.id }, B))).toBe("P0404");
    expect(await code(h("caf_enrollments_v1", P.pB, { p_facility_id: F1.id }, B))).toMatch(/42501|P0404/);
    for (const fn of ["caf_orders_v1", "caf_shifts_v1", "caf_menu_v1"]) {
      expect(await code(h(fn, P.pB, { p_facility_id: F1.id, p_from: today }, B))).toBe("P0404");
    }
    expect(await code(h("caf_issues_v1", P.pB, { p_facility_id: F1.id, p_date: today }, B))).toMatch(/42501|P0404/);
  });
});
