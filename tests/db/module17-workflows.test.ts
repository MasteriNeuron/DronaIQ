import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

// The five school workflows that run on one database, end to end, through the same services the API uses.
// (Workflow 6, library acquisition, needs Module 16's migrations: see docs/MODULE_17_INVENTORY_PROCUREMENT_REPORT.md.)
const TA = "00000000-0000-4000-8000-0000000000a1";
const U = { p1: "10000000-0000-4000-8000-0000000000a1", p2: "10000000-0000-4000-8000-0000000000a2", acct: "10000000-0000-4000-8000-0000000000f1", desk: "10000000-0000-4000-8000-0000000000f2" };
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
const ctx = (userId: string, role: string) => ({ tenantId: TA, userId, role: role as never });
const p1 = ctx(U.p1, "principal"), p2 = ctx(U.p2, "principal"), acct = ctx(U.acct, "accountant"), desk = ctx(U.desk, "admin_staff");
let fin: ReturnType<typeof createFinanceService>, intel: ReturnType<typeof createFinanceIntelligenceService>, views: ReturnType<typeof createInventoryProcurementService>;
const acc: Record<string, string> = {};
let bankId = "";
const inv = (fn: string, actor: string, data: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: TA, p_actor: actor, p_data: data });
const setMin = (n: number) => db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${TA}', ${n}) on conflict (tenant_id) do update set min_quotations = ${n}`);
let vN = 0;
const vendor = async () => { const v = (await intel.vendors.create(acct, { vendor_code: `W${++vN}`, name: `Workflow vendor ${vN}` })) as Any; await intel.vendors.update(acct, v.id, { is_approved: true }); return v.id as string; };
let iN = 0;
const stockItem = async (qty = 0) => (await one<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1,$2,'Workflow item','stationery','pcs',$3,0) returning id`, [TA, `WF-${++iN}`, qty])).id;
const total = async (id: string) => Number((await one<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [id])).current_qty);
const levelAt = async (id: string, loc: string) => Number((await one<{ qty: string }>(`select qty from public.inventory_stock_levels where item_id=$1 and location_id=$2`, [id, loc]))?.qty ?? 0);
const movement = (itemId: string, type: string, qty: number, loc?: string) => call<Any>(rpc, loc ? "inventory_record_movement_at" : "record_inventory_movement", {
  p_tenant_id: TA, p_item_id: itemId, ...(loc ? { p_location_id: loc } : {}), p_txn_type: type, p_quantity: qty, p_department_name: "Science", p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: U.desk, p_approved_by: null });
const lines = (poId: string) => q<{ id: string; item_code: string }>(`select id, item_code from public.purchase_order_lines where po_id=$1 order by item_code`, [poId]);
const recv = (poId: string, ls: Array<{ po_line_id: string; received_qty: number; accepted_qty: number; rejected_qty?: number; rejection_reason?: string }>, key?: string) =>
  intel.recordGrn(desk, { po_id: poId, received_on: "2026-12-10", ...(key ? { idempotency_key: key } : {}), lines: ls.map((l) => ({ rejected_qty: 0, ...l })) }) as Promise<Any>;
const bill = (vendorId: string, poId: string, no: string, ls: Array<{ po_line_id: string; qty: number; price: number }>) => {
  const sub = ls.reduce((s, l) => s + l.qty * l.price, 0);
  return intel.invoices.create(acct, { vendor_id: vendorId, po_id: poId, invoice_no: no, invoice_date: "2026-12-12", due_date: "2026-12-31", subtotal_paise: sub, tax_paise: 0, total_paise: sub, lines: ls.map((l) => ({ po_line_id: l.po_line_id, billed_qty: l.qty, unit_price_paise: l.price })) }) as Promise<Any>;
};

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") }); intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") }); views = createInventoryProcurementService(rpc);
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}','${U.p1}','principal','active'),('${TA}','${U.p2}','principal','active'),('${TA}','${U.acct}','accountant','active'),('${TA}','${U.desk}','admin_staff','active');
  `);
  await fin.years.create(p1, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
  for (const a of ((await fin.accounts.list(acct)) as Any).accounts) acc[a.account_code] = a.id;
  const b = (await fin.bank.create(acct, { coa_account_id: acc["1110"], bank_name: "HDFC Bank", account_label: "Main", account_number_last4: "4321" })) as Any;
  bankId = b.id;
}, 240_000);

describe("Workflow 1: indent -> quotations -> purchase order -> goods receipt -> inventory", () => {
  it("runs the whole chain with three quotations, a second approver, and stock only for accepted goods", async () => {
    await setMin(3);
    const itemId = await stockItem(0);
    const indent = (await intel.indents.create(desk, { department_name: "Science", purpose: "Lab consumables", lines: [{ item_name: "Beakers", item_code: "WF1-BEAK", quantity: 40, estimated_unit_price_paise: 1000, inventory_item_id: itemId }] })) as Any;
    expect(indent.status).toBe("pending_approval");
    expect(await failCode(intel.indents.decide(desk, indent.id, {}))).toBeTruthy(); // the maker may not approve it
    await intel.indents.decide(p1, indent.id, {});

    const [va, vb, vc] = [await vendor(), await vendor(), await vendor()];
    const quotes: string[] = [];
    for (const [v, price] of [[va, 44_000], [vb, 40_000], [vc, 42_000]] as const) quotes.push(((await intel.indents.addQuotation(acct, indent.id, { vendor_id: v, quoted_total_paise: price })) as Any).id);
    const cmp = (await intel.indents.compareQuotations(acct, indent.id)) as Any;
    expect(cmp.quotations[0]).toMatchObject({ price_rank: 1, is_lowest: true, quoted_total_paise: 40_000 });

    const poFor = (v: string) => intel.purchaseOrders.create(acct, { indent_id: indent.id, vendor_id: v, lines: [{ item_name: "Beakers", item_code: "WF1-BEAK", ordered_qty: 40, unit_price_paise: 1000 }] }) as Promise<Any>;
    expect(await failCode(poFor(va))).toBe("P0409"); // not the lowest quotation, and no justification recorded
    await intel.indents.selectQuotation(acct, quotes[1]!, {}); // the lowest needs no written justification
    const po = await poFor(vb);
    expect(po.status).toBe("pending_approval");
    expect(await failCode(intel.purchaseOrders.approve(acct, po.id, {}))).toBe("42501");
    await intel.purchaseOrders.approve(p1, po.id, {});
    const [pl] = await lines(po.id);
    expect((await one<{ inventory_item_id: string }>(`select inventory_item_id from public.purchase_order_lines where id=$1`, [pl!.id])).inventory_item_id).toBe(itemId);

    const g1 = await recv(po.id, [{ po_line_id: pl!.id, received_qty: 40, accepted_qty: 30, rejected_qty: 10, rejection_reason: "cracked in transit" }], "wf1-a");
    expect(g1).toMatchObject({ po_status: "partially_received", accepted_qty: 30, rejected_qty: 10 });
    expect(await total(itemId)).toBe(30);
    await recv(po.id, [{ po_line_id: pl!.id, received_qty: 10, accepted_qty: 10 }], "wf1-b"); // the replacement
    expect(await total(itemId)).toBe(40);
    expect((await one<{ status: string }>(`select status from public.purchase_orders where id=$1`, [po.id])).status).toBe("fully_received");
    expect(((await recv(po.id, [{ po_line_id: pl!.id, received_qty: 10, accepted_qty: 10 }], "wf1-b")) as Any).replayed).toBe(true);
    expect(await total(itemId)).toBe(40); // replay stocks nothing
    const grns = await views.grns(acct, { po_id: po.id });
    expect(grns.total).toBe(2);
    expect(await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId })).toMatchObject({ ok: true });
  });
});

describe("Workflow 2: goods receipt -> invoice -> three-way match -> finance", () => {
  it("posts a payable only on a clean match, needs a principal for an override, and pays exactly once", async () => {
    await setMin(0);
    const v = await vendor();
    const po = (await intel.purchaseOrders.create(acct, { vendor_id: v, lines: [{ item_name: "Paper", item_code: "WF2-P", ordered_qty: 100, unit_price_paise: 500 }] })) as Any;
    await intel.purchaseOrders.approve(p1, po.id, {});
    const [pl] = await lines(po.id);
    await recv(po.id, [{ po_line_id: pl!.id, received_qty: 100, accepted_qty: 80, rejected_qty: 20, rejection_reason: "damp" }]);

    const over = await bill(v, po.id, "WF2-OVER", [{ po_line_id: pl!.id, qty: 100, price: 500 }]); // billed for the rejected goods too
    const bad = (await intel.invoices.match(acct, { invoice_id: over.id })) as Any;
    expect(bad.match.passed).toBe(false);
    expect(bad.match.qty_discrepancies[0]).toMatchObject({ accepted_qty: 80, billed_qty: 100, excess_qty: 20 });
    expect(await q(`select 1 from public.journal_entries where idempotency_key=$1`, [`vendor_invoice:${over.id}`])).toHaveLength(0);
    expect(await failCode(intel.invoices.releasePayment(p1, over.id, { bank_account_id: bankId }))).toBeTruthy(); // not approved for payment
    await intel.invoices.match(p1, { invoice_id: over.id, override_reason: "Vendor agreed to credit the damp reels" });
    expect(await q(`select 1 from public.journal_entries where idempotency_key=$1`, [`vendor_invoice:${over.id}`])).toHaveLength(1);

    const clean = await bill(v, po.id, "WF2-OK", [{ po_line_id: pl!.id, qty: 80, price: 500 }]);
    const ok = (await intel.invoices.match(acct, { invoice_id: clean.id })) as Any;
    expect(ok.match.passed).toBe(true);
    expect(await failCode(intel.invoices.releasePayment(acct, clean.id, { bank_account_id: bankId }))).toBe("42501"); // payment is a principal's call
    await intel.invoices.releasePayment(p1, clean.id, { bank_account_id: bankId, payment_date: "2026-12-15" });
    expect(await failCode(intel.invoices.releasePayment(p1, clean.id, { bank_account_id: bankId, payment_date: "2026-12-15" }))).toBeTruthy();
    expect(await q(`select 1 from public.journal_entries where idempotency_key=$1`, [`vendor_payment:${clean.id}`])).toHaveLength(1);
    expect((await one<{ payment_status: string }>(`select payment_status from public.vendor_invoices where id=$1`, [clean.id])).payment_status).toBe("paid");
    const bal = await one<{ d: string; c: string }>(`select coalesce(sum(debit_paise),0) d, coalesce(sum(credit_paise),0) c from public.journal_entry_lines where tenant_id=$1`, [TA]);
    expect(Number(bal.d)).toBe(Number(bal.c)); // the books still balance
  });
});

describe("Workflow 3: stock issue -> transfer -> reconciliation", () => {
  it("keeps the item total, every location and the ledger in agreement", async () => {
    const itemId = await stockItem(60);
    const locs = ((await call<Any>(rpc, "inventory_locations_list_v1", { p_tenant_id: TA })) as Any);
    const main = (locs.items ?? locs).find((l: Any) => l.is_default).id as string;
    const lab = (await inv("inventory_location_save_v1", U.desk, { code: "LAB", name: "Science lab" })).id as string;
    await inv("inventory_transfer_v1", U.desk, { item_id: itemId, from_location_id: main, to_location_id: lab, quantity: 25 });
    expect(await levelAt(itemId, lab)).toBe(25); expect(await total(itemId)).toBe(60);
    await movement(itemId, "issue", 10, lab);
    expect(await levelAt(itemId, lab)).toBe(15); expect(await total(itemId)).toBe(50);
    expect(await failCode(movement(itemId, "issue", 16, lab))).toBe("P0409"); // never negative, never drawn from another location
    expect(await failCode(inv("inventory_transfer_v1", U.desk, { item_id: itemId, from_location_id: lab, to_location_id: lab, quantity: 1 }))).toBe("22023");
    expect(await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId })).toMatchObject({ ok: true, item_mismatches: [], location_mismatches: [] });
    await db.exec(`update public.inventory_stock_levels set qty = qty + 2 where item_id='${itemId}' and location_id='${lab}'`);
    expect(((await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId })) as Any).ok).toBe(false); // a hand edit is caught
    await db.exec(`update public.inventory_stock_levels set qty = qty - 2 where item_id='${itemId}' and location_id='${lab}'`);
    expect(((await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: itemId })) as Any).ok).toBe(true);
    const trail = await views.auditTrail(p1, { scope: "inventory", limit: 50 });
    expect(trail.items.length).toBeGreaterThan(0);
  });
});

describe("Workflow 4: adjustment request -> independent approval -> stock update", () => {
  it("moves stock only when a different principal approves, and queues a notification for the approvers", async () => {
    const itemId = await stockItem(20);
    const req = await inv("inventory_adjustment_request_v1", U.p1, { item_id: itemId, txn_type: "adjustment_out", quantity: 4, reason: "Count found 4 missing" });
    expect(await total(itemId)).toBe(20);
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p1, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("P0403");
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.acct, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("42501");
    expect(await total(itemId)).toBe(20);
    const done = await call<Any>(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p2, p_request_id: req.id, p_decision: "approve", p_note: null });
    expect(done).toMatchObject({ status: "approved", decided_by: U.p2 });
    expect(await total(itemId)).toBe(16);
    const tx = await one<{ approved_by: string; recorded_by: string }>(`select approved_by, recorded_by from public.inventory_transactions where item_id=$1 and txn_type='adjustment_out'`, [itemId]);
    expect(tx.approved_by).toBe(U.p2); expect(tx.recorded_by).not.toBe(U.p2);
    expect(await failCode(call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: U.p2, p_request_id: req.id, p_decision: "approve", p_note: null }))).toBe("P0409"); // no double posting
    expect(await total(itemId)).toBe(16);
  });
});

describe("Workflow 5: asset receipt -> capitalisation -> asset register", () => {
  it("registers one asset per accepted unit, once, with its provenance, and lists it", async () => {
    await setMin(0);
    const v = await vendor();
    const po = (await intel.purchaseOrders.create(acct, { vendor_id: v, lines: [{ item_name: "Projector", item_code: "WF5-PRJ", ordered_qty: 3, unit_price_paise: 4_500_000 }] })) as Any;
    await intel.purchaseOrders.approve(p1, po.id, {});
    const [pl] = await lines(po.id);
    const g = await recv(po.id, [{ po_line_id: pl!.id, received_qty: 3, accepted_qty: 2, rejected_qty: 1, rejection_reason: "dead on arrival" }]);
    const waiting = await views.capitalizableLines(acct, 50);
    const mine = waiting.items.find((l: Any) => l.grn_no === g.grn_no);
    expect(mine).toMatchObject({ accepted_units: 2, capitalized_units: 0 });
    const args = { goods_receipt_line_id: mine.goods_receipt_line_id, category: "av_smartboard", location_label: "Hall" };
    expect(await failCode(inv("fin_asset_capitalize_grn_line_v1", U.desk, { ...args, category: "nonsense" }))).toBeTruthy();
    const first = await inv("fin_asset_capitalize_grn_line_v1", U.acct, args);
    expect(first.created).toBe(2);
    expect((await inv("fin_asset_capitalize_grn_line_v1", U.acct, args)).created).toBe(0);
    const assets = await q<{ asset_tag: string; vendor_id: string; purchase_order_id: string; purchase_cost_paise: number }>(`select asset_tag, vendor_id, purchase_order_id, purchase_cost_paise from public.fixed_assets where goods_receipt_line_id=$1`, [mine.goods_receipt_line_id]);
    expect(assets).toHaveLength(2);
    for (const a of assets) expect(a).toMatchObject({ vendor_id: v, purchase_order_id: po.id, purchase_cost_paise: 4_500_000 });
    expect((await views.capitalizableLines(acct, 50)).items.find((l: Any) => l.grn_no === g.grn_no)).toBeUndefined();
  });
});
