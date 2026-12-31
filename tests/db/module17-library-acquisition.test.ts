import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb, migrationFiles } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";

/**
 * Workflow 6: library acquisition -> procurement -> goods receipt.
 * Module 16 (the library) owns library_acquisition_*; it is not in this branch. This suite therefore runs only where Module 16's
 * migrations (20261219016*) are present, and is reported as SKIPPED otherwise. It was run, and passed, on a scratch checkout that
 * applied Module 16's three migrations on top of this branch (see docs/MODULE_17_INVENTORY_PROCUREMENT_REPORT.md).
 */
const hasM16 = migrationFiles().some((n) => n.startsWith("20261219016"));
const TA = "00000000-0000-4000-8000-0000000000a1";
const U = { p1: "10000000-0000-4000-8000-0000000000a1", p2: "10000000-0000-4000-8000-0000000000a2", acct: "10000000-0000-4000-8000-0000000000f1", desk: "10000000-0000-4000-8000-0000000000f2", teacher: "10000000-0000-4000-8000-0000000000d1" };
type Any = ReturnType<typeof JSON.parse>;

describe.skipIf(!hasM16)("Workflow 6: library acquisition through procurement (needs Module 16 migrations)", () => {
  let db: PGlite, rpc: Rpc, intel: ReturnType<typeof createFinanceIntelligenceService>;
  const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
  const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
  const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
  const ctx = (userId: string, role: string) => ({ tenantId: TA, userId, role: role as never });
  const p1 = ctx(U.p1, "principal"), acct = ctx(U.acct, "accountant"), desk = ctx(U.desk, "admin_staff");
  const lib = (fn: string, actor: string, args: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: TA, p_actor_id: actor, ...args });

  beforeAll(async () => {
    db = await createDb(); rpc = pgliteRpc(db);
    const fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") });
    intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
    await db.exec(`
      insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
      insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A');
      insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}','${U.p1}','principal','active'),('${TA}','${U.p2}','principal','active'),('${TA}','${U.acct}','accountant','active'),('${TA}','${U.desk}','admin_staff','active'),('${TA}','${U.teacher}','teacher','active');
    `);
    await fin.years.create(p1, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
    await fin.accounts.seedDefault(acct);
    await db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${TA}', 0)`);
  }, 240_000);

  it("a library request binds to an approved indent, and books are added only for goods that procurement accepted", async () => {
    const book = (await one<{ id: string }>(`insert into public.library_books (tenant_id, title, author, category, total_copies, available_copies, is_reference_only) values ($1,'Synthetic Atlas','Synthetic Author','reference',0,0,false) returning id`, [TA])).id;
    const indent = (await intel.indents.create(desk, { department_name: "Library", purpose: "New atlases", lines: [{ item_name: "Atlas", item_code: "LIB-ATLAS", quantity: 5, estimated_unit_price_paise: 30_000 }] })) as Any;
    const indentLine = (await one<{ id: string }>(`select id from public.purchase_indent_lines where indent_id=$1`, [indent.id])).id;
    const ask = (copies: number, actor = U.desk) => lib("library_acquisition_request_v1", actor, { p_indent_id: indent.id, p_items: [{ book_id: book, indent_line_id: indentLine, copies }] });

    expect(await failCode(ask(5))).toBe("P0409"); // the indent is not approved yet
    await intel.indents.decide(p1, indent.id, {});
    expect(await failCode(ask(5, U.teacher))).toBe("42501");
    expect(await failCode(ask(50))).toBe("P0409"); // more copies than the indent asked for
    const req = await ask(5);
    expect((await ask(5)).replayed).toBe(true);
    const item = await one<{ id: string }>(`select id from public.library_acquisition_items where request_id=$1`, [req.id]);

    const vendor = (await intel.vendors.create(acct, { vendor_code: "LIBV", name: "Synthetic booksellers" })) as Any;
    await intel.vendors.update(acct, vendor.id, { is_approved: true });
    const po = (await intel.purchaseOrders.create(acct, { indent_id: indent.id, vendor_id: vendor.id, lines: [{ item_name: "Atlas", item_code: "LIB-ATLAS", ordered_qty: 5, unit_price_paise: 30_000 }] })) as Any;
    const pol = (await one<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po.id])).id;
    const grnLineFor = async (g: Any) => (await one<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id])).id;

    // Before the order is approved, nothing can be received into the library.
    await intel.purchaseOrders.approve(p1, po.id, {});
    const g1 = (await intel.recordGrn(desk, { po_id: po.id, received_on: "2026-12-10", idempotency_key: "lib-1", lines: [{ po_line_id: pol, received_qty: 4, accepted_qty: 3, rejected_qty: 1, rejection_reason: "torn cover" }] })) as Any;
    const gl1 = await grnLineFor(g1);
    expect(await failCode(lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl1, p_copies: 4 }))).toBe("P0409"); // only 3 were accepted
    // A receipt carries an idempotency key: the same key is a replay, never a second set of copies.
    expect((await lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl1, p_copies: 3, p_idempotency_key: "recv-1" })).replayed).toBe(false);
    expect((await lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl1, p_copies: 3, p_idempotency_key: "recv-1" })).replayed).toBe(true);
    // Without a key, a repeat is a new receipt and is bounded by what procurement accepted: nothing is left on this line.
    expect(await failCode(lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl1, p_copies: 3 }))).toBe("P0409");
    expect(await one(`select total_copies, available_copies from public.library_books where id=$1`, [book])).toMatchObject({ total_copies: 3, available_copies: 3 });
    expect((await one<{ status: string }>(`select status from public.library_acquisition_requests where id=$1`, [req.id])).status).toBe("partially_received");

    // The replacement delivery completes the order, and then the request.
    const g2 = (await intel.recordGrn(desk, { po_id: po.id, received_on: "2026-12-12", idempotency_key: "lib-2", lines: [{ po_line_id: pol, received_qty: 2, accepted_qty: 2, rejected_qty: 0 }] })) as Any;
    const gl2 = await grnLineFor(g2);
    expect(await failCode(lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl2, p_copies: 3 }))).toBe("P0409"); // 3 + 3 > 5
    await lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl2, p_copies: 2 });
    expect((await one<{ status: string }>(`select status from public.library_acquisition_requests where id=$1`, [req.id])).status).toBe("received");
    expect(await one(`select total_copies from public.library_books where id=$1`, [book])).toMatchObject({ total_copies: 5 });
    expect(Number((await one<{ n: string }>(`select count(*) n from public.library_copies where acquisition_receipt_id is not null and book_id=$1`, [book])).n)).toBe(5);
    expect((await one<{ status: string }>(`select status from public.purchase_orders where id=$1`, [po.id])).status).toBe("fully_received");
  });

  it("a rejected goods-receipt note adds no books", async () => {
    const book = (await one<{ id: string }>(`insert into public.library_books (tenant_id, title, author, category, total_copies, available_copies, is_reference_only) values ($1,'Synthetic Dictionary','Synthetic Author','reference',0,0,false) returning id`, [TA])).id;
    const indent = (await intel.indents.create(desk, { department_name: "Library", purpose: "Dictionaries", lines: [{ item_name: "Dictionary", item_code: "LIB-DICT", quantity: 2, estimated_unit_price_paise: 20_000 }] })) as Any;
    await intel.indents.decide(p1, indent.id, {});
    const indentLine = (await one<{ id: string }>(`select id from public.purchase_indent_lines where indent_id=$1`, [indent.id])).id;
    const req = await lib("library_acquisition_request_v1", U.desk, { p_indent_id: indent.id, p_items: [{ book_id: book, indent_line_id: indentLine, copies: 2 }] });
    const item = await one<{ id: string }>(`select id from public.library_acquisition_items where request_id=$1`, [req.id]);
    const vendor = (await intel.vendors.create(acct, { vendor_code: "LIBV2", name: "Synthetic booksellers two" })) as Any;
    await intel.vendors.update(acct, vendor.id, { is_approved: true });
    const po = (await intel.purchaseOrders.create(acct, { indent_id: indent.id, vendor_id: vendor.id, lines: [{ item_name: "Dictionary", item_code: "LIB-DICT", ordered_qty: 2, unit_price_paise: 20_000 }] })) as Any;
    await intel.purchaseOrders.approve(p1, po.id, {});
    const pol = (await one<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po.id])).id;
    const g = (await intel.recordGrn(desk, { po_id: po.id, received_on: "2026-12-10", lines: [{ po_line_id: pol, received_qty: 2, accepted_qty: 2, rejected_qty: 0 }] })) as Any;
    const gl = (await one<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id])).id;
    await db.query(`update public.goods_receipt_notes set inspection_status='rejected' where id=$1`, [g.grn_id]);
    expect(await failCode(lib("library_acquisition_receive_v1", U.desk, { p_item_id: item.id, p_grn_line_id: gl, p_copies: 2 }))).toBe("P0409");
    expect(await one(`select total_copies from public.library_books where id=$1`, [book])).toMatchObject({ total_copies: 0 });
  });
});
