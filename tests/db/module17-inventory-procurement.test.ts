import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";

// Module 17: GRN correctness, procurement -> inventory, locations and controls, quotation controls, journal validation, asset provenance.
const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  p1: "10000000-0000-4000-8000-0000000000a1", p2: "10000000-0000-4000-8000-0000000000a2", acct: "10000000-0000-4000-8000-0000000000f1", desk: "10000000-0000-4000-8000-0000000000f2",
  teacher: "10000000-0000-4000-8000-0000000000d1", pB: "10000000-0000-4000-8000-0000000000b1",
};
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const apiCode = (e: ApiError) => (e.status === 403 ? "42501" : e.status === 404 ? "P0404" : e.status === 409 ? "P0409" : e.status === 422 ? "22023" : String(e.status));  // the campus gate answers before the database, with the database's own meaning
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return apiCode(e); throw e; } throw new Error("expected failure"); };
const ctx = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role: role as never });
const p1 = ctx(TA, U.p1, "principal"), p2 = ctx(TA, U.p2, "principal"), acct = ctx(TA, U.acct, "accountant"), desk = ctx(TA, U.desk, "admin_staff"), teacher = ctx(TA, U.teacher, "teacher"), pB = ctx(TB, U.pB, "principal");
let fin: ReturnType<typeof createFinanceService>, intel: ReturnType<typeof createFinanceIntelligenceService>;
const acc: Record<string, string> = {};
const inv = (tenant: string, fn: string, actor: string, data: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor: actor, p_data: data });
const setMin = (n: number) => db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${TA}', ${n}) on conflict (tenant_id) do update set min_quotations = ${n}`);
let vendorN = 0;
const vendor = async () => {
  const code = `V${++vendorN}`;
  const v = (await intel.vendors.create(acct, { vendor_code: code, name: `Vendor ${code}` })) as Any;
  await intel.vendors.update(acct, v.id, { is_approved: true });
  return v.id as string;
};
let itemN = 0;
const item = async (qty = 0) => (await one<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1, $2, 'Test item', 'stationery', 'pcs', $3, 0) returning id`, [TA, `IT-${++itemN}`, qty])).id;
const level = async (itemId: string, loc: string) => Number((await one<{ qty: string }>(`select qty from public.inventory_stock_levels where item_id=$1 and location_id=$2`, [itemId, loc]))?.qty ?? 0);
const total = async (itemId: string) => Number((await one<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [itemId])).current_qty);

/** An approved, received-ready purchase order with one line per spec (direct PO, quotation rule off). */
async function approvedPo(lines: Array<{ item_code: string; qty: number; price?: number; inventory_item_id?: string }>) {
  await setMin(0);
  const vendorId = await vendor();
  const po = (await intel.purchaseOrders.create(acct, { vendor_id: vendorId, lines: lines.map((l) => ({ item_name: `Item ${l.item_code}`, item_code: l.item_code, ordered_qty: l.qty, unit_price_paise: l.price ?? 10_000, inventory_item_id: l.inventory_item_id })) })) as Any;
  await intel.purchaseOrders.approve(p1, po.id, {});
  const poLines = await q<{ id: string; item_code: string }>(`select id, item_code from public.purchase_order_lines where po_id=$1 order by item_code`, [po.id]);
  return { poId: po.id as string, vendorId, lines: poLines };
}
const grn = (poId: string, lines: Array<{ po_line_id: string; received_qty: number; accepted_qty: number; rejected_qty?: number; rejection_reason?: string }>, extra: object = {}) =>
  intel.recordGrn(desk, { po_id: poId, received_on: "2026-12-10", lines: lines.map((l) => ({ rejected_qty: 0, ...l })), ...extra }) as Promise<Any>;

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") }); intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.p1}', 'principal', 'active'), ('${TA}', '${U.p2}', 'principal', 'active'), ('${TA}', '${U.acct}', 'accountant', 'active'), ('${TA}', '${U.desk}', 'admin_staff', 'active'),
      ('${TA}', '${U.teacher}', 'teacher', 'active'), ('${TB}', '${U.pB}', 'principal', 'active');
  `);
  await fin.years.create(p1, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
  for (const a of ((await fin.accounts.list(acct)) as Any).accounts) acc[a.account_code] = a.id;
  await fin.bank.create(acct, { coa_account_id: acc["1110"], bank_name: "HDFC Bank", account_label: "Main", account_number_last4: "4321" });
}, 240_000);

describe("Phase A: GRN correctness", () => {
  it("a rejected delivery leaves the order partially received until a replacement is accepted", async () => {
    const po = await approvedPo([{ item_code: "A-1", qty: 100 }]);
    const line = po.lines[0]!;
    const g1 = await grn(po.poId, [{ po_line_id: line.id, received_qty: 100, accepted_qty: 90, rejected_qty: 10, rejection_reason: "cracked" }]);
    expect(g1).toMatchObject({ po_status: "partially_received", accepted_qty: 90, rejected_qty: 10, replayed: false });
    expect(Number((await one<{ accepted_qty: string }>(`select accepted_qty from public.purchase_order_lines where id=$1`, [line.id])).accepted_qty)).toBe(90);
    const g2 = await grn(po.poId, [{ po_line_id: line.id, received_qty: 10, accepted_qty: 10 }]);
    expect(g2).toMatchObject({ po_status: "fully_received", replayed: false });
    expect((await one<{ status: string }>(`select status from public.purchase_orders where id=$1`, [po.poId])).status).toBe("fully_received");
  });
  it("cannot accept more than was ordered, and a refused receipt writes nothing", async () => {
    const po = await approvedPo([{ item_code: "A-2", qty: 10 }]);
    const before = Number((await one<{ n: string }>(`select count(*) n from public.goods_receipt_notes`)).n);
    expect(await failCode(grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 11, accepted_qty: 11 }]))).toBe("22023");
    expect(Number((await one<{ n: string }>(`select count(*) n from public.goods_receipt_notes`)).n)).toBe(before);
    expect(Number((await one<{ accepted_qty: string }>(`select accepted_qty from public.purchase_order_lines where id=$1`, [po.lines[0]!.id])).accepted_qty)).toBe(0);
  });
  it("a retry with the same idempotency key replays the first receipt", async () => {
    const po = await approvedPo([{ item_code: "A-3", qty: 10 }]);
    const body = [{ po_line_id: po.lines[0]!.id, received_qty: 4, accepted_qty: 4 }];
    const a = await grn(po.poId, body, { idempotency_key: "retry-key-1" });
    const b = await grn(po.poId, body, { idempotency_key: "retry-key-1" });
    expect(b).toMatchObject({ grn_id: a.grn_id, replayed: true });
    expect(Number((await one<{ n: string }>(`select count(*) n from public.goods_receipt_notes where po_id=$1`, [po.poId])).n)).toBe(1);
    expect(Number((await one<{ accepted_qty: string }>(`select accepted_qty from public.purchase_order_lines where id=$1`, [po.lines[0]!.id])).accepted_qty)).toBe(4);
    const other = await approvedPo([{ item_code: "A-4", qty: 5 }]);
    expect(await failCode(grn(other.poId, [{ po_line_id: other.lines[0]!.id, received_qty: 1, accepted_qty: 1 }], { idempotency_key: "retry-key-1" }))).toBe("P0409");
  });
});

describe("Phase B: procurement to inventory", () => {
  it("a stock-linked GRN line stocks in the accepted quantity once, and unlinked lines are reported as not stocked", async () => {
    const itemId = await item(0);
    const po = await approvedPo([{ item_code: "B-1", qty: 50, inventory_item_id: itemId }, { item_code: "B-2", qty: 5 }]);
    const [l1, l2] = po.lines;
    const g = await grn(po.poId, [{ po_line_id: l1!.id, received_qty: 50, accepted_qty: 45, rejected_qty: 5, rejection_reason: "wet" }, { po_line_id: l2!.id, received_qty: 5, accepted_qty: 5 }], { idempotency_key: "b-1" });
    expect(await total(itemId)).toBe(45);
    const txns = await q<{ txn_type: string; quantity: string; reference_no: string }>(`select txn_type, quantity, reference_no from public.inventory_transactions where item_id=$1`, [itemId]);
    expect(txns).toHaveLength(1);
    expect(txns[0]).toMatchObject({ txn_type: "stock_in", reference_no: g.grn_no });
    const report = g.stock_report as Any[];
    expect(report.find((r) => r.po_line_id === l1!.id)).toMatchObject({ stock_status: "stocked" });
    expect(report.find((r) => r.po_line_id === l2!.id)).toMatchObject({ stock_status: "not_stocked", stock_reason: "no_inventory_item_linked" });
    // replay does not stock again
    const again = await grn(po.poId, [{ po_line_id: l1!.id, received_qty: 50, accepted_qty: 45, rejected_qty: 5, rejection_reason: "wet" }, { po_line_id: l2!.id, received_qty: 5, accepted_qty: 5 }], { idempotency_key: "b-1" });
    expect(again.replayed).toBe(true);
    expect(await total(itemId)).toBe(45);
    expect((await q(`select 1 from public.inventory_transactions where item_id=$1`, [itemId]))).toHaveLength(1);
  });
  it("an all-rejected line stocks nothing", async () => {
    const itemId = await item(0);
    const po = await approvedPo([{ item_code: "B-3", qty: 5, inventory_item_id: itemId }]);
    const g = await grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 5, accepted_qty: 0, rejected_qty: 5, rejection_reason: "wrong item" }]);
    expect(await total(itemId)).toBe(0);
    expect((g.stock_report as Any[])[0]).toMatchObject({ stock_status: "not_stocked", stock_reason: "nothing_accepted" });
  });
  it("a PO line inherits the item from the approved indent line with the same code", async () => {
    const itemId = await item(0);
    await setMin(0);
    const indent = (await intel.indents.create(desk, { department_name: "Office", purpose: "Stationery", lines: [{ item_name: "Pens", item_code: "B-PEN", quantity: 20, estimated_unit_price_paise: 500, inventory_item_id: itemId }] })) as Any;
    await intel.indents.decide(p1, indent.id, {});
    const vendorId = await vendor();
    const po = (await intel.purchaseOrders.create(acct, { indent_id: indent.id, vendor_id: vendorId, lines: [{ item_name: "Pens", item_code: "B-PEN", ordered_qty: 20, unit_price_paise: 500 }] })) as Any;
    expect((await one<{ inventory_item_id: string }>(`select inventory_item_id from public.purchase_order_lines where po_id=$1`, [po.id])).inventory_item_id).toBe(itemId);
  });
  it("rejects an inventory item that belongs to another tenant", async () => {
    const foreign = (await one<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1,'FOREIGN','x','stationery','pcs',0,0) returning id`, [TB])).id;
    await setMin(0);
    const vendorId = await vendor();
    expect(await failCode(intel.purchaseOrders.create(acct, { vendor_id: vendorId, lines: [{ item_name: "x", ordered_qty: 1, unit_price_paise: 1, inventory_item_id: foreign }] }))).toBe("P0404");
  });
});

describe("Phase C: locations, transfers, reconciliation, maker-checker", () => {
  let main = "", store = "", itemId = "";
  it("backfills a default location and keeps the item total equal to the sum of its locations", async () => {
    itemId = await item(30);
    const locs = (await call<Any>(rpc, "inventory_locations_list_v1", { p_tenant_id: TA })) as Any;
    const def = (locs.items ?? locs).find((l: Any) => l.is_default);
    expect(def).toBeTruthy(); main = def.id;
    expect(await level(itemId, main)).toBe(30);
    store = (await inv(TA, "inventory_location_save_v1", U.desk, { code: "STORE2", name: "Second store" })).id;
    expect(await failCode(inv(TA, "inventory_location_save_v1", U.desk, { code: "STORE2", name: "dup" }))).toBe("P0409");
    expect(await failCode(inv(TA, "inventory_location_save_v1", U.teacher, { code: "X", name: "x" }))).toBe("42501");
  });
  it("a transfer moves stock atomically without changing the total, and cannot overdraw", async () => {
    const t = await inv(TA, "inventory_transfer_v1", U.desk, { item_id: itemId, from_location_id: main, to_location_id: store, quantity: 12 });
    expect(t).toMatchObject({ from_qty_after: 18, to_qty_after: 12 });
    expect(await total(itemId)).toBe(30);
    expect(await level(itemId, main)).toBe(18); expect(await level(itemId, store)).toBe(12);
    expect(await failCode(inv(TA, "inventory_transfer_v1", U.desk, { item_id: itemId, from_location_id: main, to_location_id: store, quantity: 19 }))).toBe("P0409");
    expect(await failCode(inv(TA, "inventory_transfer_v1", U.desk, { item_id: itemId, from_location_id: main, to_location_id: main, quantity: 1 }))).toBe("22023");
    expect(await level(itemId, main)).toBe(18);
    expect(await q(`select 1 from public.inventory_stock_levels where qty < 0`)).toHaveLength(0);
  });
  it("an issue never makes a location negative and never draws across locations", async () => {
    const movement = (qty: number, loc?: string) => call<Any>(rpc, loc ? "inventory_record_movement_at" : "record_inventory_movement", {
      p_tenant_id: TA, p_item_id: itemId, ...(loc ? { p_location_id: loc } : {}), p_txn_type: "issue", p_quantity: qty, p_department_name: "Office", p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: U.desk, p_approved_by: null });
    expect(await failCode(movement(13, store))).toBe("P0409");
    await movement(12, store);
    expect(await level(itemId, store)).toBe(0); expect(await total(itemId)).toBe(18);
    expect(await failCode(movement(19))).toBe("P0409");
    const r = await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId });
    expect(r).toMatchObject({ ok: true, item_mismatches: [], location_mismatches: [] });
  });
  it("reconciliation reports a hand-edited level", async () => {
    await db.exec(`update public.inventory_stock_levels set qty = qty + 1 where item_id='${itemId}' and location_id='${main}'`);
    const r = await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId });
    expect(r.ok).toBe(false); expect(r.item_mismatches).toHaveLength(1); expect(r.location_mismatches).toHaveLength(1);
    await db.exec(`update public.inventory_stock_levels set qty = qty - 1 where item_id='${itemId}' and location_id='${main}'`);
    expect((await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId })).ok).toBe(true);
  });
  it("an adjustment needs a second principal: the requester cannot decide it", async () => {
    const req = await inv(TA, "inventory_adjustment_request_v1", U.p1, { item_id: itemId, txn_type: "adjustment_out", quantity: 3, reason: "Count found 3 missing" });
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p1, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("P0403");
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.acct, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("42501");
    expect(await total(itemId)).toBe(18);
    const done = await call<Any>(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p2, p_request_id: req.id, p_decision: "approve", p_note: null });
    expect(done).toMatchObject({ status: "approved", decided_by: U.p2 });
    expect(await total(itemId)).toBe(15);
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p2, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("P0409");
  });
  it("a rejection needs a reason and changes nothing", async () => {
    const req = await inv(TA, "inventory_adjustment_request_v1", U.desk, { item_id: itemId, txn_type: "adjustment_in", quantity: 100, reason: "Found a box in the store" });
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p1, p_request_id: req.id, p_decision: "reject", p_note: null }))).toBe("22023");
    await call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p1, p_request_id: req.id, p_decision: "reject", p_note: "Not verified" });
    expect(await total(itemId)).toBe(15);
  });
  it("the database itself refuses a self-approved adjustment, even called directly", async () => {
    expect(await failCode(call(rpc, "record_inventory_movement", { p_tenant_id: TA, p_item_id: itemId, p_txn_type: "adjustment_in", p_quantity: 1, p_department_name: null, p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: U.p1, p_approved_by: U.p1 }))).toBe("P0403");
    expect(await denied(db.query(`insert into public.inventory_transactions (tenant_id, item_id, txn_type, quantity, qty_before, qty_after, recorded_by, approved_by) values ($1,$2,'adjustment_in',1,15,16,$3,$3)`, [TA, itemId, U.p1]))).toBe("23514");
  });
  it("is isolated per school: another school's principal sees none of it", async () => {
    expect(await q(`select 1 from public.inventory_locations where tenant_id='${TB}'`)).toHaveLength(0);
    expect(await failCode(inv(TB, "inventory_transfer_v1", U.pB, { item_id: itemId, from_location_id: main, to_location_id: store, quantity: 1 }))).toBe("P0404");
    const seen = await as(db, { role: "authenticated", userId: U.pB }, () => db.query(`select 1 from public.inventory_stock_levels`));
    expect(seen.rows).toHaveLength(0);
    const staff = await as(db, { role: "authenticated", userId: U.desk }, () => db.query(`select 1 from public.inventory_stock_levels`));
    expect(staff.rows.length).toBeGreaterThan(0);
    expect(await denied(as(db, { role: "authenticated", userId: U.desk }, () => db.query(`update public.inventory_stock_levels set qty = 999`)))).toBe("42501");
  });
});

describe("Phase D: quotation controls", () => {
  const indentWith = async (vendorsAndPrices: number[]) => {
    const indent = (await intel.indents.create(desk, { department_name: "Office", purpose: "Chairs", lines: [{ item_name: "Chair", item_code: "D-CH", quantity: 10, estimated_unit_price_paise: 1000 }] })) as Any;
    await intel.indents.decide(p1, indent.id, {});
    const vendors: string[] = [], quotes: string[] = [];
    for (const price of vendorsAndPrices) {
      const v = await vendor(); vendors.push(v);
      quotes.push(((await intel.indents.addQuotation(acct, indent.id, { vendor_id: v, quoted_total_paise: price })) as Any).id);
    }
    return { indentId: indent.id as string, vendors, quotes };
  };
  const poFor = (indentId: string, vendorId: string) => intel.purchaseOrders.create(acct, { indent_id: indentId, vendor_id: vendorId, lines: [{ item_name: "Chair", item_code: "D-CH", ordered_qty: 10, unit_price_paise: 1000 }] }) as Promise<Any>;

  it("defaults to three quotations and is a principal-only setting", async () => {
    await db.exec(`delete from public.procurement_settings`);
    expect(await intel.procurementControls.getSettings(acct)).toMatchObject({ min_quotations: 3, source: "default" });
    expect(await failCode(intel.procurementControls.setMinQuotations(acct, { min_quotations: 1 }))).toBe("42501");
    expect(await intel.procurementControls.setMinQuotations(p1, { min_quotations: 3 })).toMatchObject({ min_quotations: 3, source: "configured" });
  });
  it("blocks a purchase with fewer than three vendors' quotations, then allows it with three", async () => {
    await setMin(3);
    const i = await indentWith([30_000, 28_000]);
    expect(await failCode(poFor(i.indentId, i.vendors[0]!))).toBe("P0409");
    const v3 = await vendor(); await intel.indents.addQuotation(acct, i.indentId, { vendor_id: v3, quoted_total_paise: 25_000 });
    const cmp = (await intel.indents.compareQuotations(acct, i.indentId)) as Any;
    expect(cmp).toMatchObject({ distinct_vendors: 3, minimum_required: 3, meets_minimum: true });
    expect(cmp.quotations[0]).toMatchObject({ price_rank: 1, is_lowest: true, quoted_total_paise: 25_000 });
    expect((await poFor(i.indentId, v3)).id).toBeTruthy();
  });
  it("choosing a dearer vendor needs a written justification", async () => {
    await setMin(3);
    const i = await indentWith([30_000, 28_000, 25_000]);
    expect(await failCode(poFor(i.indentId, i.vendors[0]!))).toBe("P0409");
    expect(await failCode(intel.indents.selectQuotation(acct, i.quotes[0]!, {}))).toBe("22023");
    expect(await failCode(intel.indents.selectQuotation(acct, i.quotes[0]!, { justification: "too short" }))).toBe("22023");
    await intel.indents.evaluateQuotation(acct, i.quotes[0]!, { price_score: 2, quality_score: 5, delivery_score: 4, remarks: "Best build quality" });
    const sel = (await intel.indents.selectQuotation(acct, i.quotes[0]!, { justification: "Only vendor with a five-year frame warranty" })) as Any;
    expect(sel).toMatchObject({ is_selected: true, selected_by: U.acct });
    expect((await poFor(i.indentId, i.vendors[0]!)).id).toBeTruthy();
    expect(await failCode(intel.indents.evaluateQuotation(teacher, i.quotes[1]!, { price_score: 3, quality_score: 3, delivery_score: 3 }))).toBe("42501");
  });
  it("a direct purchase needs an approved exception that a different principal decides, and it works once", async () => {
    await setMin(3);
    const v = await vendor();
    const direct = () => intel.purchaseOrders.create(acct, { vendor_id: v, lines: [{ item_name: "Emergency pump", ordered_qty: 1, unit_price_paise: 5000 }] }) as Promise<Any>;
    const ex = (await intel.procurementControls.requestException(p1, { vendor_id: v, reason: "Water pump failed; only one local supplier" })) as Any;
    expect(ex).toMatchObject({ status: "pending", requested_by: U.p1 });
    expect(await failCode(direct())).toBe("P0409");
    expect(await failCode(intel.procurementControls.decideException(p1, ex.id, { decision: "approve" }))).toBe("P0403");
    expect(await failCode(intel.procurementControls.decideException(acct, ex.id, { decision: "approve" }))).toBe("42501");
    expect(await intel.procurementControls.decideException(p2, ex.id, { decision: "approve", note: "Urgent" })).toMatchObject({ status: "approved", decided_by: U.p2 });
    const po = await direct();
    expect(po.id).toBeTruthy();
    expect(await failCode(direct())).toBe("P0409");
    expect((await one<{ used_by_po_id: string }>(`select used_by_po_id from public.procurement_quotation_exceptions where id=$1`, [ex.id])).used_by_po_id).toBe(po.id);
  });
  it("is scoped to its school", async () => {
    await setMin(3);
    expect(await failCode(intel.procurementControls.decideException(pB, "00000000-0000-4000-8000-0000000000ee", { decision: "approve" }))).toBe("P0404");
    expect(await intel.procurementControls.getSettings(pB)).toMatchObject({ min_quotations: 3, source: "default" });
  });
});

describe("Phase D: journal validation", () => {
  it("rejects a payable journal that does not reconcile to the invoice or credits the wrong account", async () => {
    await setMin(0);
    const po = await approvedPo([{ item_code: "J-1", qty: 10, price: 10_000 }]);
    await grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 10, accepted_qty: 10 }]);
    const i = (await intel.invoices.create(acct, { vendor_id: po.vendorId, po_id: po.poId, invoice_no: "J-INV-1", invoice_date: "2026-12-12", due_date: "2026-12-31", subtotal_paise: 100_000, tax_paise: 0, total_paise: 100_000, lines: [{ po_line_id: po.lines[0]!.id, billed_qty: 10, unit_price_paise: 10_000 }] })) as Any;
    const commit = (journal: unknown) => call<Any>(rpc, "fin_invoice_match_commit", { p_tenant_id: TA, p_actor: U.p1, p_invoice_id: i.id, p_result: { passed: true, qty_discrepancies: [], price_discrepancies: [], total_variance_paise: 0, grn_ids: [] }, p_override_reason: null, p_journal: journal, p_anomalies: [] });
    const line = (account: string, d: number, c: number) => ({ account_id: acc[account], debit_paise: d, credit_paise: c, dimension_json: {} });
    const base = { entry_date: "2026-12-12", idempotency_key: `vendor_invoice:${i.id}`, narration: "bad" };
    expect(await failCode(commit({ ...base, lines: [line("5400", 90_000, 0), line("2400", 0, 90_000)] }))).toBe("22023"); // does not reconcile to the invoice
    expect(await failCode(commit({ ...base, lines: [line("5400", 100_000, 0), line("1110", 0, 100_000)] }))).toBe("22023"); // credits the bank, not the payable account
    expect(await failCode(commit({ ...base, lines: [line("5400", 100_000, 0), line("2400", 0, 99_000)] }))).toBe("22023"); // unbalanced
    expect((await one<{ payable_journal_id: string | null }>(`select payable_journal_id from public.vendor_invoices where id=$1`, [i.id])).payable_journal_id).toBeNull();
    const ok = await commit({ ...base, lines: [line("5400", 100_000, 0), line("2400", 0, 100_000)] });
    expect(ok.payable_journal_id).toBeTruthy();
  });
});

describe("Phase E: asset provenance and capitalization", () => {
  it("capitalizes accepted units once, however often it is called, and links them to the vendor, PO and receipt line", async () => {
    const po = await approvedPo([{ item_code: "E-1", qty: 5, price: 250_000 }]);
    const g = await grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 5, accepted_qty: 4, rejected_qty: 1, rejection_reason: "scratched" }]);
    const grnLine = (await one<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id])).id;
    const args = { goods_receipt_line_id: grnLine, category: "it_hardware", location_label: "Computer lab" };
    expect(await failCode(inv(TA, "fin_asset_capitalize_grn_line_v1", U.teacher, args))).toBe("42501");
    const first = await inv(TA, "fin_asset_capitalize_grn_line_v1", U.acct, args);
    expect(first.created).toBe(4);
    const again = await inv(TA, "fin_asset_capitalize_grn_line_v1", U.acct, args);
    expect(again.created).toBe(0);
    const assets = await q<{ asset_tag: string; vendor_id: string; purchase_order_id: string; goods_receipt_line_id: string; purchase_cost_paise: number }>(`select asset_tag, vendor_id, purchase_order_id, goods_receipt_line_id, purchase_cost_paise from public.fixed_assets where goods_receipt_line_id=$1 order by asset_tag`, [grnLine]);
    expect(assets).toHaveLength(4);
    expect(new Set(assets.map((a) => a.asset_tag)).size).toBe(4);
    for (const a of assets) expect(a).toMatchObject({ vendor_id: po.vendorId, purchase_order_id: po.poId, goods_receipt_line_id: grnLine, purchase_cost_paise: 250000 });
  });
  it("refuses provenance that contradicts itself", async () => {
    const a = await approvedPo([{ item_code: "E-2", qty: 1 }]);
    const b = await approvedPo([{ item_code: "E-3", qty: 1 }]);
    const g = await grn(a.poId, [{ po_line_id: a.lines[0]!.id, received_qty: 1, accepted_qty: 1 }]);
    const grnLine = (await one<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id])).id;
    expect(await denied(db.query(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, purchase_order_id, goods_receipt_line_id) values ($1,'BAD-1','x','other','here',$2,$3)`, [TA, b.poId, grnLine]))).toBe("23514");
    expect(await q(`select 1 from public.fixed_assets where asset_tag='BAD-1'`)).toHaveLength(0);
  });
  it("an asset without provenance is still valid", async () => {
    await db.exec(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label) values ('${TA}','PLAIN-1','Bench','furniture','Hall')`);
    expect(await q(`select 1 from public.fixed_assets where asset_tag='PLAIN-1' and goods_receipt_line_id is null`)).toHaveLength(1);
  });
});
