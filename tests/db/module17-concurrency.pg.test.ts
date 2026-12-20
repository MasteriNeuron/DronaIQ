import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error -- `pg` ships no types in this repo and the driver is only used by this opt-in real-PostgreSQL suite
import pg from "pg";
import { BOOTSTRAP, migrationFiles } from "./harness";
import { JSON_ARGS } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";

/**
 * Module 17 concurrency and migration replay on a REAL PostgreSQL server (PGlite is single-connection and cannot race).
 * Runs only when DATABASE_URL points at a disposable server; it creates and drops its own scratch database there.
 * Without DATABASE_URL the whole file is skipped, and the report must say NOT RUN.
 */
const URL_ = process.env.DATABASE_URL;
type Any = ReturnType<typeof JSON.parse>;
const TA = "00000000-0000-4000-8000-0000000000a1";
const U = { p1: "10000000-0000-4000-8000-0000000000a1", p2: "10000000-0000-4000-8000-0000000000a2", acct: "10000000-0000-4000-8000-0000000000f1", desk: "10000000-0000-4000-8000-0000000000f2" };

describe.skipIf(!URL_)("Module 17 on real PostgreSQL", () => {
  let admin: pg.Client, pool: pg.Pool, dbName = "";
  let intel: ReturnType<typeof createFinanceIntelligenceService>, fin: ReturnType<typeof createFinanceService>;
  const rpc: Rpc = {
    async rpc(fn, args = {}) {
      const keys = Object.keys(args);
      const params = keys.map((k) => { const v = args[k]; return Array.isArray(v) && !JSON_ARGS.has(k) ? `{${v.map((x) => `"${String(x)}"`).join(",")}}` : v && typeof v === "object" ? JSON.stringify(v) : v; });
      const c = await pool.connect();
      try {
        await c.query("set role service_role");
        const res = await c.query(`select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, params);
        return { data: res.fields.length === 1 && res.fields[0]!.name === fn ? (res.rows[0]?.[fn] ?? null) : res.rows, error: null };
      } catch (e) { const err = e as { code?: string; message: string }; return { data: null, error: { code: err.code, message: err.message } }; }
      finally { try { await c.query("reset role"); } finally { c.release(); } }
    },
  };
  const ctx = (userId: string, role: string) => ({ tenantId: TA, userId, role: role as never });
  const p1 = ctx(U.p1, "principal"), acct = ctx(U.acct, "accountant"), desk = ctx(U.desk, "admin_staff");
  const sql = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await pool.query<T>(s, p)).rows;
  const settle = async (ps: Array<Promise<unknown>>) => { const r = await Promise.allSettled(ps); return { ok: r.filter((x) => x.status === "fulfilled").length, failed: r.filter((x) => x.status === "rejected").map((x) => (x as PromiseRejectedResult).reason as RpcError) }; };
  let n = 0;
  const approvedPo = async (itemCode: string, qty: number, inventoryItemId?: string) => {
    await pool.query(`insert into public.procurement_settings (tenant_id, min_quotations) values ($1, 0) on conflict (tenant_id) do update set min_quotations = 0`, [TA]);
    const v = (await intel.vendors.create(acct, { vendor_code: `PV${++n}`, name: `V${n}` })) as Any;
    await intel.vendors.update(acct, v.id, { is_approved: true });
    const po = (await intel.purchaseOrders.create(acct, { vendor_id: v.id, lines: [{ item_name: itemCode, item_code: itemCode, ordered_qty: qty, unit_price_paise: 1000, inventory_item_id: inventoryItemId }] })) as Any;
    await intel.purchaseOrders.approve(p1, po.id, {});
    return { poId: po.id as string, lineId: (await sql<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po.id]))[0]!.id };
  };
  const grn = (poId: string, lineId: string, qty: number, key?: string) => intel.recordGrn(desk, { po_id: poId, received_on: "2026-12-10", ...(key ? { idempotency_key: key } : {}), lines: [{ po_line_id: lineId, received_qty: qty, accepted_qty: qty, rejected_qty: 0 }] }) as Promise<Any>;
  const newItem = async (qty: number) => (await sql<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1, $2, 'x', 'stationery', 'pcs', $3, 0) returning id`, [TA, `C-${++n}`, qty]))[0]!.id;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ }); await admin.connect();
    dbName = `m17_conc_${process.pid}_${Date.now() % 100000}`;
    await admin.query(`create database ${dbName}`);
    // roles are cluster-wide: tolerate a re-run
    const u = new URL(URL_!); u.pathname = `/${dbName}`;
    pool = new pg.Pool({ connectionString: u.toString(), max: 24 });
    pool.on("error", () => undefined);
    const boot = BOOTSTRAP.replace(/create role (\w+) ([^;]*);/g, (_m, role: string, opts: string) => `do $$ begin if not exists (select 1 from pg_roles where rolname = '${role}') then create role ${role} ${opts}; end if; end $$;`);
    await pool.query(boot);
    for (const f of migrationFiles()) await pool.query(readFileSync(join(process.cwd(), "supabase", "migrations", f), "utf8"));
    fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") }); intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
    await pool.query(`insert into auth.users (id) values ${Object.values(U).map((x) => `('${x}')`).join(",")}; insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A');
      insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${U.p1}', 'principal', 'active'), ('${TA}', '${U.p2}', 'principal', 'active'), ('${TA}', '${U.acct}', 'accountant', 'active'), ('${TA}', '${U.desk}', 'admin_staff', 'active');`);
    await fin.years.create(p1, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
    await fin.accounts.seedDefault(acct);
  }, 300_000);
  afterAll(async () => { await pool?.end(); if (admin) { await admin.query(`drop database if exists ${dbName}`); await admin.end(); } });

  it("replays every migration on a real server", async () => {
    expect((await sql<{ n: string }>(`select count(*) n from pg_proc where proname = 'fin_asset_capitalize_grn_line_v1'`))[0]!.n).toBe("1");
  });

  it("eight parallel retries of one GRN create exactly one receipt and one stock-in", async () => {
    const item = await newItem(0), po = await approvedPo("R-1", 10, item);
    const r = await settle(Array.from({ length: 8 }, () => grn(po.poId, po.lineId, 6, "same-key")));
    expect(r.ok).toBe(8);
    expect((await sql<{ n: string }>(`select count(*) n from public.goods_receipt_notes where po_id=$1`, [po.poId]))[0]!.n).toBe("1");
    expect((await sql<{ n: string }>(`select count(*) n from public.inventory_transactions where item_id=$1`, [item]))[0]!.n).toBe("1");
    expect((await sql<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [item]))[0]!.current_qty).toBe("6.00");
  });

  it("parallel receipts can never accept more than was ordered", async () => {
    const item = await newItem(0), po = await approvedPo("R-2", 10, item);
    const r = await settle(Array.from({ length: 6 }, () => grn(po.poId, po.lineId, 3)));
    expect(r.ok).toBe(3);
    expect(r.failed.every((e) => e.code === "22023")).toBe(true);
    expect((await sql<{ accepted_qty: string }>(`select accepted_qty from public.purchase_order_lines where id=$1`, [po.lineId]))[0]!.accepted_qty).toBe("9.00");
    expect((await sql<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [item]))[0]!.current_qty).toBe("9.00");
  });

  it("parallel issues never take stock below zero", async () => {
    const item = await newItem(10);
    const issue = () => call(rpc, "record_inventory_movement", { p_tenant_id: TA, p_item_id: item, p_txn_type: "issue", p_quantity: 1, p_department_name: "Office", p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: U.desk, p_approved_by: null });
    const r = await settle(Array.from({ length: 16 }, issue));
    expect(r.ok).toBe(10);
    expect(r.failed.every((e) => e.code === "P0409")).toBe(true);
    expect((await sql<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [item]))[0]!.current_qty).toBe("0.00");
    expect(await sql(`select 1 from public.inventory_stock_levels where qty < 0`)).toHaveLength(0);
    expect(await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: item })).toMatchObject({ ok: true });
  });

  it("parallel transfers conserve the total and never overdraw the source", async () => {
    const item = await newItem(10);
    const main = (await sql<{ id: string }>(`select id from public.inventory_locations where tenant_id=$1 and is_default`, [TA]))[0]!.id;
    const store = (await call<Any>(rpc, "inventory_location_save_v1", { p_tenant_id: TA, p_actor: U.desk, p_data: { code: `S${++n}`, name: "Store" } })).id as string;
    const move = () => call(rpc, "inventory_transfer_v1", { p_tenant_id: TA, p_actor: U.desk, p_data: { item_id: item, from_location_id: main, to_location_id: store, quantity: 1 } });
    const r = await settle(Array.from({ length: 16 }, move));
    expect(r.ok).toBe(10);
    const levels = await sql<{ location_id: string; qty: string }>(`select location_id, qty from public.inventory_stock_levels where item_id=$1`, [item]);
    expect(Object.fromEntries(levels.map((l: { location_id: string; qty: string }) => [l.location_id, l.qty]))).toEqual({ [main]: "0.00", [store]: "10.00" });
    expect((await sql<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [item]))[0]!.current_qty).toBe("10.00");
    expect(await call<Any>(rpc, "inventory_reconcile_v1", { p_tenant_id: TA, p_item_id: item })).toMatchObject({ ok: true });
  });

  it("two principals racing to decide one adjustment apply it exactly once", async () => {
    const item = await newItem(10);
    const req = await call<Any>(rpc, "inventory_adjustment_request_v1", { p_tenant_id: TA, p_actor: U.desk, p_data: { item_id: item, txn_type: "adjustment_out", quantity: 4, reason: "Damaged in storage" } });
    const decide = (actor: string) => call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: TA, p_actor: actor, p_request_id: req.id, p_decision: "approve", p_note: null });
    const r = await settle([decide(U.p1), decide(U.p2), decide(U.p1), decide(U.p2)]);
    expect(r.ok).toBe(1);
    expect((await sql<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [item]))[0]!.current_qty).toBe("6.00");
  });

  it("parallel capitalization of one receipt line creates each unit once", async () => {
    const po = await approvedPo("R-3", 6);
    const g = await grn(po.poId, po.lineId, 6);
    const line = (await sql<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id]))[0]!.id;
    const cap = () => call<Any>(rpc, "fin_asset_capitalize_grn_line_v1", { p_tenant_id: TA, p_actor: U.acct, p_data: { goods_receipt_line_id: line, category: "furniture", location_label: "Hall" } });
    const r = await settle(Array.from({ length: 6 }, cap));
    expect(r.ok).toBeGreaterThan(0);
    expect((await sql<{ n: string }>(`select count(*) n from public.fixed_assets where goods_receipt_line_id=$1`, [line]))[0]!.n).toBe("6");
    expect((await sql<{ n: string }>(`select count(distinct asset_tag) n from public.fixed_assets where goods_receipt_line_id=$1`, [line]))[0]!.n).toBe("6");
  });

  it("parallel links of one document reference to one record leave exactly one live link", async () => {
    const po = await approvedPo("R-4", 2);
    const body = { entity_type: "purchase_order", entity_id: po.poId, doc_kind: "purchase_order", label: "Signed PO", document_ref: "tenant-a/po/race.pdf" };
    const r = await settle(Array.from({ length: 8 }, () => call<Any>(rpc, "proc_document_link_add_v1", { p_tenant_id: TA, p_actor: U.acct, p_data: body })));
    expect(r.ok).toBe(8);
    expect((await sql<{ n: string }>(`select count(*) n from public.procurement_document_links where entity_id=$1 and removed_at is null`, [po.poId]))[0]!.n).toBe("1");
  });

  it("parallel payment releases for one invoice post exactly one payment", async () => {
    const po = await approvedPo("R-5", 5);
    await grn(po.poId, po.lineId, 5);
    const vendorId = (await sql<{ vendor_id: string }>(`select vendor_id from public.purchase_orders where id=$1`, [po.poId]))[0]!.vendor_id;
    const inv = (await intel.invoices.create(acct, { vendor_id: vendorId, po_id: po.poId, invoice_no: "RACE-1", invoice_date: "2026-12-12", due_date: "2026-12-31", subtotal_paise: 5000, tax_paise: 0, total_paise: 5000, lines: [{ po_line_id: po.lineId, billed_qty: 5, unit_price_paise: 1000 }] })) as Any;
    expect(((await intel.invoices.match(acct, { invoice_id: inv.id })) as Any).match.passed).toBe(true);
    const chart = ((await fin.accounts.list(acct)) as Any).accounts as Any[];
    const bank = (await fin.bank.create(acct, { coa_account_id: chart.find((a) => a.account_code === "1110").id, bank_name: "HDFC Bank", account_label: "Race", account_number_last4: "9999" })) as Any;
    const pay = () => intel.invoices.releasePayment(p1, inv.id, { bank_account_id: bank.id, payment_date: "2026-12-15" });
    const r = await settle(Array.from({ length: 6 }, pay));
    expect(r.ok).toBe(1);
    expect((await sql<{ n: string }>(`select count(*) n from public.journal_entries where idempotency_key=$1`, [`vendor_payment:${inv.id}`]))[0]!.n).toBe("1");
    expect((await sql<{ payment_status: string }>(`select payment_status from public.vendor_invoices where id=$1`, [inv.id]))[0]!.payment_status).toBe("paid");
  });
});
