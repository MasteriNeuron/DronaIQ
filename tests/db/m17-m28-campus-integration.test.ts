import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { seedMulticampus, T, U, C } from "./multicampus-fixture";

// Module 17 x Module 28: campus scope on locations, stock movements, transfers, indents, orders and assets.
// Runs only on the integration branch (needs Module 28's migrations and fixture).
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc, intel: ReturnType<typeof createFinanceIntelligenceService>;
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const one = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<R>(sql, p))[0]!;
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return e.status === 403 ? "42501" : e.status === 404 ? "P0404" : e.status === 409 ? "P0409" : String(e.status); throw e; } throw new Error("expected failure"); };
const ctx = (userId: string, role: string) => ({ tenantId: T.A, userId, role: role as never });
const pA = ctx(U.pA, "principal"), pA2 = ctx(U.pA2, "principal"), cpMain = ctx(U.cpMain, "principal"), office = ctx(U.office, "admin_staff"), acct = ctx(U.acct, "accountant");
const inv = (fn: string, actor: string, data: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: T.A, p_actor: actor, p_data: data });
const setCampus = (actor: string, kind: string, id: string, campus: string | null) => call<Any>(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: actor, p_kind: kind, p_id: id, p_campus: campus });
const move = (item: string, loc: string, by: string, type = "issue", qty = 1) => call<Any>(rpc, "inventory_record_movement_at", { p_tenant_id: T.A, p_item_id: item, p_location_id: loc, p_txn_type: type, p_quantity: qty, p_department_name: "Office", p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: by, p_approved_by: null });
let locMain = "", locNorth = "", itemId = "";

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  const fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") });
  intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
  await fin.years.create(pA, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
  await db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${T.A}', 0)`);
  locMain = (await inv("inventory_location_save_v1", U.pA, { code: "MAIN-STORE", name: "Main campus store" })).id;
  locNorth = (await inv("inventory_location_save_v1", U.pA, { code: "NORTH-STORE", name: "North campus store" })).id;
  await setCampus(U.pA, "location", locMain, C.main); await setCampus(U.pA, "location", locNorth, C.north);
  itemId = (await one<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1,'CAMP-1','Chalk','stationery','box',0,0) returning id`, [T.A])).id;
  await db.exec(`update public.inventory_items set current_qty = 0 where id='${itemId}'`);
  await call(rpc, "inventory_record_movement_at", { p_tenant_id: T.A, p_item_id: itemId, p_location_id: locMain, p_txn_type: "stock_in", p_quantity: 50, p_department_name: null, p_issued_to_staff_id: null, p_reference_no: "open", p_notes: null, p_recorded_by: U.pA, p_approved_by: null });
  await call(rpc, "inventory_record_movement_at", { p_tenant_id: T.A, p_item_id: itemId, p_location_id: locNorth, p_txn_type: "stock_in", p_quantity: 30, p_department_name: null, p_issued_to_staff_id: null, p_reference_no: "open", p_notes: null, p_recorded_by: U.pA, p_approved_by: null });
}, 300_000);

describe("schema", () => {
  it("adds campus_id with a same-school foreign key to the four tables, and a restrictive read policy", async () => {
    for (const t of ["inventory_locations", "purchase_indents", "purchase_orders", "fixed_assets"]) {
      expect((await q(`select 1 from information_schema.columns where table_name=$1 and column_name='campus_id'`, [t])).length).toBe(1);
      expect((await q(`select 1 from pg_constraint where conname=$1`, [`${t}_campus_fk`])).length).toBe(1);
      const pol = await one<{ permissive: string }>(`select permissive from pg_policies where tablename=$1 and policyname=$2`, [t, `${t}_campus_scope`]);
      expect(pol.permissive).toBe("RESTRICTIVE");
    }
  });
  it("refuses another school's campus", async () => {
    const e = await db.query(`update public.inventory_locations set campus_id = $1 where id = $2`, [C.bMain, locMain]).then(() => "ok", (x: { code?: string }) => x.code);
    expect(e).toBe("23503");
  });
});

describe("assigning a campus", () => {
  it("is a school manager's decision, only to an active campus, and is audited", async () => {
    expect(await failCode(setCampus(U.office, "location", locMain, C.main))).toBe("42501");
    expect(await failCode(setCampus(U.pA, "location", locMain, C.south))).toBe("P0409"); // the south campus is still a draft
    expect(await failCode(setCampus(U.pA, "bogus", locMain, C.main))).toBe("22023");
    expect(await failCode(call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: "00000000-0000-4000-8000-0000000000ee", p_campus: C.main }))).toBe("P0404");
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='inventory.campus_set'`, [T.A])).length).toBeGreaterThanOrEqual(2);
  });
});

describe("stock movements and transfers", () => {
  it("lets a campus-scoped person move stock only at their own campus", async () => {
    // office is admin_staff scoped to the north campus; cpMain is a principal scoped to the main campus
    expect(await failCode(move(itemId, locMain, U.office))).toBe("42501");
    await move(itemId, locNorth, U.office);
    await move(itemId, locMain, U.cpMain);
    expect(await failCode(move(itemId, locNorth, U.cpMain))).toBe("42501");
    await move(itemId, locMain, U.pA); await move(itemId, locNorth, U.pA); // a school-wide principal reaches both
  });
  it("needs access to both ends of a transfer", async () => {
    expect(await failCode(inv("inventory_transfer_v1", U.office, { item_id: itemId, from_location_id: locNorth, to_location_id: locMain, quantity: 1 }))).toBe("42501");
    expect(await failCode(inv("inventory_transfer_v1", U.cpMain, { item_id: itemId, from_location_id: locMain, to_location_id: locNorth, quantity: 1 }))).toBe("42501");
    const t = await inv("inventory_transfer_v1", U.pA, { item_id: itemId, from_location_id: locMain, to_location_id: locNorth, quantity: 2 });
    expect(t.from_qty_after).toBeDefined();
  });
  it("keeps the ledger consistent after refused attempts", async () => {
    expect(await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: T.A, p_item_id: itemId })).toMatchObject({ ok: true });
  });
  it("a person scoped to one campus cannot approve an adjustment at another campus; a school-wide principal can", async () => {
    const req = await inv("inventory_adjustment_request_v1", U.pA, { item_id: itemId, location_id: locNorth, txn_type: "adjustment_out", quantity: 1, reason: "Count found one missing" });
    const before = Number((await one<{ qty: string }>(`select qty from public.inventory_stock_levels where item_id=$1 and location_id=$2`, [itemId, locNorth])).qty);
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: T.A, p_actor: U.cpMain, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("42501");
    expect(Number((await one<{ qty: string }>(`select qty from public.inventory_stock_levels where item_id=$1 and location_id=$2`, [itemId, locNorth])).qty)).toBe(before);
    expect((await one<{ status: string }>(`select status from public.inventory_adjustment_requests where id=$1`, [req.id])).status).toBe("pending");
    await call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: T.A, p_actor: U.pA2, p_request_id: req.id, p_decision: "approve", p_note: null });
    expect(Number((await one<{ qty: string }>(`select qty from public.inventory_stock_levels where item_id=$1 and location_id=$2`, [itemId, locNorth])).qty)).toBe(before - 1);
  });
});

describe("indents, orders and assets", () => {
  it("takes the creator's campus by default, and a decision must come from someone allowed at that campus", async () => {
    const ind = (await intel.indents.create(office, { department_name: "Reception", purpose: "North campus stationery", lines: [{ item_name: "Pens", item_code: "NC-PEN", quantity: 10, estimated_unit_price_paise: 500 }] })) as Any;
    expect((await one<{ campus_id: string }>(`select campus_id from public.purchase_indents where id=$1`, [ind.id])).campus_id).toBe(C.north);
    expect(await failCode(intel.indents.decide(cpMain, ind.id, {}))).toBe("42501"); // the main-campus principal cannot approve a north indent
    await intel.indents.decide(pA, ind.id, {});

    const v = (await intel.vendors.create(acct, { vendor_code: "CV1", name: "Campus vendor" })) as Any; await intel.vendors.update(acct, v.id, { is_approved: true });
    const po = (await intel.purchaseOrders.create(acct, { indent_id: ind.id, vendor_id: v.id, lines: [{ item_name: "Pens", item_code: "NC-PEN", ordered_qty: 10, unit_price_paise: 500 }] })) as Any;
    expect((await one<{ campus_id: string }>(`select campus_id from public.purchase_orders where id=$1`, [po.id])).campus_id).toBe(C.north); // inherited from the indent
    expect(await failCode(intel.purchaseOrders.approve(cpMain, po.id, {}))).toBe("42501");
    await intel.purchaseOrders.approve(pA2, po.id, {});
  });
  it("refuses an order whose campus contradicts its indent", async () => {
    const ind = (await intel.indents.create(office, { department_name: "Reception", purpose: "More pens", lines: [{ item_name: "Pens", item_code: "NC-PEN2", quantity: 1, estimated_unit_price_paise: 500 }] })) as Any;
    await intel.indents.decide(pA, ind.id, {});
    const v = (await intel.vendors.create(acct, { vendor_code: "CV2", name: "Campus vendor two" })) as Any; await intel.vendors.update(acct, v.id, { is_approved: true });
    const e = await db.query(`insert into public.purchase_orders (tenant_id, financial_year_id, po_no, indent_id, vendor_id, subtotal_paise, total_paise, created_by, campus_id) select $1, financial_year_id, 'PO-X', $2, $3, 1, 1, $4, $5 from public.purchase_indents where id = $2`, [T.A, ind.id, v.id, U.pA, C.main]).then(() => "ok", (x: { code?: string }) => x.code);
    expect(e).toBe("22023");
  });
  it("registers an asset at the order's campus, and a person scoped to another campus cannot", async () => {
    const po = (await one<{ id: string }>(`select id from public.purchase_orders where campus_id=$1 limit 1`, [C.north]));
    const [pl] = await q<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po.id]);
    const g = (await intel.recordGrn(ctx(U.pA, "principal"), { po_id: po.id, received_on: "2026-12-10", lines: [{ po_line_id: pl!.id, received_qty: 10, accepted_qty: 10, rejected_qty: 0 }] })) as Any;
    const gl = (await one<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id])).id;
    const args = { goods_receipt_line_id: gl, category: "other", location_label: "North office" };
    expect(await failCode(inv("fin_asset_capitalize_grn_line_v1", U.cpMain, args))).toBe("42501"); // scoped to the main campus
    expect((await q(`select 1 from public.fixed_assets where goods_receipt_line_id=$1`, [gl])).length).toBe(0); // nothing half-created
    const made = await inv("fin_asset_capitalize_grn_line_v1", U.pA2, args);
    expect(made.created).toBe(10);
    expect((await q<{ campus_id: string }>(`select distinct campus_id from public.fixed_assets where goods_receipt_line_id=$1`, [gl])).map((r) => r.campus_id)).toEqual([C.north]);
    const e = await db.query(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, created_by, campus_id) values ($1,'X-1','x','other','x',$2,$3)`, [T.A, U.office, C.main]).then(() => "ok", (x: { code?: string }) => x.code);
    expect(e).toBe("42501");
  });
});

describe("reads", () => {
  it("lists only the ids a person may see: everything for school-wide, their campus for scoped", async () => {
    const ids = async (actor: string, kind: string) => ((await call<Any>(rpc, "m17_campus_visible_ids_v1", { p_tenant: T.A, p_actor: actor, p_kind: kind })) as string[]);
    expect(new Set(await ids(U.pA, "location"))).toEqual(new Set([locMain, locNorth].concat((await ids(U.pA, "location")).filter((i) => ![locMain, locNorth].includes(i)))));
    expect(await ids(U.office, "location")).toEqual([locNorth]);
    expect(await ids(U.cpMain, "location")).toEqual([locMain]);
    expect((await ids(U.office, "purchase_order")).length).toBeGreaterThan(0);
    expect(await ids(U.cpMain, "purchase_order")).toEqual([]);
    expect(await ids(U.parent, "location")).toEqual([]);
  });
  it("is not visible across schools", async () => {
    expect(await call<Any>(rpc, "m17_campus_visible_ids_v1", { p_tenant: T.B, p_actor: U.pB, p_kind: "location" })).not.toContain(locMain);
  });
});

describe("no change for a school without campus scopes", () => {
  it("school B (no scopes) runs procurement exactly as before", async () => {
    const pB = { tenantId: T.B, userId: U.pB, role: "principal" as never };
    const loc = await call<Any>(rpc, "inventory_location_save_v1", { p_tenant_id: T.B, p_actor: U.pB, p_data: { code: "B-STORE", name: "B store" } });
    expect(loc.id).toBeTruthy();
    expect((await one<{ campus_id: string | null }>(`select campus_id from public.inventory_locations where id=$1`, [loc.id])).campus_id).toBeNull();
    void pB;
  });
});
