import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createInventoryProcurementService, documentLinkInput } from "@/lib/modules/inventory-procurement/service";
import { notify, NOTIFY_TEMPLATES } from "@/lib/modules/inventory-procurement/notify";

// Module 17 completion: read models for the screens, document references, and notification events for Module 18.
const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  p1: "10000000-0000-4000-8000-0000000000a1", p2: "10000000-0000-4000-8000-0000000000a2", acct: "10000000-0000-4000-8000-0000000000f1", desk: "10000000-0000-4000-8000-0000000000f2",
  teacher: "10000000-0000-4000-8000-0000000000d1", pB: "10000000-0000-4000-8000-0000000000b1",
};
type Any = ReturnType<typeof JSON.parse>;
const DOC1 = "m25:doc:aaaaaaaa-0000-4000-8000-00000000d001", DOC2 = "m25:doc:aaaaaaaa-0000-4000-8000-00000000d002";
let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
const ctx = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role: role as never });
const p1 = ctx(TA, U.p1, "principal"), acct = ctx(TA, U.acct, "accountant"), desk = ctx(TA, U.desk, "admin_staff"), teacher = ctx(TA, U.teacher, "teacher"), pB = ctx(TB, U.pB, "principal");
let fin: ReturnType<typeof createFinanceService>, intel: ReturnType<typeof createFinanceIntelligenceService>, views: ReturnType<typeof createInventoryProcurementService>;
const setMin = (n: number) => db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${TA}', ${n}) on conflict (tenant_id) do update set min_quotations = ${n}`);
let vendorN = 0;
const vendor = async () => {
  const code = `C${++vendorN}`;
  const v = (await intel.vendors.create(acct, { vendor_code: code, name: `Vendor ${code}` })) as Any;
  await intel.vendors.update(acct, v.id, { is_approved: true });
  return v.id as string;
};
async function approvedPo(lines: Array<{ item_code: string; qty: number; price?: number }>) {
  await setMin(0);
  const vendorId = await vendor();
  const po = (await intel.purchaseOrders.create(acct, { vendor_id: vendorId, lines: lines.map((l) => ({ item_name: `Item ${l.item_code}`, item_code: l.item_code, ordered_qty: l.qty, unit_price_paise: l.price ?? 10_000 })) })) as Any;
  await intel.purchaseOrders.approve(p1, po.id, {});
  const poLines = await q<{ id: string; item_code: string }>(`select id, item_code from public.purchase_order_lines where po_id=$1 order by item_code`, [po.id]);
  return { poId: po.id as string, poNo: po.po_no as string, vendorId, lines: poLines };
}
const grn = (poId: string, lines: Array<{ po_line_id: string; received_qty: number; accepted_qty: number; rejected_qty?: number; rejection_reason?: string }>, extra: object = {}) =>
  intel.recordGrn(desk, { po_id: poId, received_on: "2026-12-10", lines: lines.map((l) => ({ rejected_qty: 0, ...l })), ...extra }) as Promise<Any>;
const events = (tenant = TA) => q<{ payload: Any; idempotency_key: string }>(`select payload, idempotency_key from public.domain_events where tenant_id=$1 and event_type='comms.notify.requested' order by created_at, id`, [tenant]);

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") }); intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
  // Module 25 is not in this schema: a stand-in answers for two synthetic documents and refuses anything else, as Module 25 does for a document the person may not see.
  const known = new Set([DOC1, DOC2]);
  views = createInventoryProcurementService(rpc, { documents: { resolve: async (_c, ref) => known.has(ref) ? { resolved: true, can_download: true, document: { id: ref.slice(8), title: "Synthetic", category: "procurement", status: "active", ref, expires_on: null, current: null } } : { resolved: false, reason: "not_found" } } });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.p1}', 'principal', 'active'), ('${TA}', '${U.p2}', 'principal', 'active'), ('${TA}', '${U.acct}', 'accountant', 'active'), ('${TA}', '${U.desk}', 'admin_staff', 'active'),
      ('${TA}', '${U.teacher}', 'teacher', 'active'), ('${TB}', '${U.pB}', 'principal', 'active');
  `);
  await fin.years.create(p1, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
}, 240_000);

describe("goods receipt history", () => {
  it("shows a rejected delivery and its replacement as two receipts on the same order, newest first, with a total for paging", async () => {
    const po = await approvedPo([{ item_code: "H-1", qty: 100 }]);
    const line = po.lines[0]!;
    await grn(po.poId, [{ po_line_id: line.id, received_qty: 100, accepted_qty: 90, rejected_qty: 10, rejection_reason: "cracked" }]);
    await grn(po.poId, [{ po_line_id: line.id, received_qty: 10, accepted_qty: 10 }]);
    const r = (await views.grns(p1, { po_id: po.poId })) as Any;
    expect(r.total).toBe(2);
    expect(r.items).toHaveLength(2);
    const [newest, oldest] = r.items;
    expect(oldest.lines[0]).toMatchObject({ item_code: "H-1", received_qty: 100, accepted_qty: 90, rejected_qty: 10, rejection_reason: "cracked" });
    expect(newest.lines[0]).toMatchObject({ accepted_qty: 10, rejected_qty: 0 });
    expect(oldest).toMatchObject({ po_no: po.poNo, inspection_status: "partial_reject" });
    const paged = (await views.grns(p1, { po_id: po.poId, limit: 1, offset: 1 })) as Any;
    expect(paged.total).toBe(2);
    expect(paged.items).toHaveLength(1);
    expect(paged.items[0].id).toBe(oldest.id);
  });
  it("never shows another school's receipts", async () => {
    expect(((await views.grns(pB, {})) as Any)).toMatchObject({ total: 0, items: [] });
  });
  it("refuses a limit outside 1..200", async () => {
    await expect(views.grns(p1, { limit: 500 })).rejects.toThrow();
  });
});

describe("audit trail", () => {
  it("lists procurement actions with the actor and role, newest first, and filters by scope", async () => {
    const all = (await views.auditTrail(p1, {})) as Any;
    expect(all.total).toBeGreaterThan(0);
    expect(all.items[0]).toHaveProperty("actor_user_id");
    expect(all.items.every((x: Any) => /^(inventory|procurement|assets)\./.test(x.action))).toBe(true);
    const proc = (await views.auditTrail(p1, { scope: "procurement" })) as Any;
    expect(proc.items.every((x: Any) => x.action.startsWith("procurement."))).toBe(true);
    expect(proc.items.map((x: Any) => x.action)).toContain("procurement.grn_recorded");
    const times = proc.items.map((x: Any) => Date.parse(x.created_at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    const none = (await views.auditTrail(p1, { scope: "assets" })) as Any;
    expect(none.items.every((x: Any) => x.action.startsWith("assets."))).toBe(true);
  });
  it("never reports another school's actions, and never exposes a hashed address", async () => {
    await db.exec(`insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, ip_hash) values ('${TB}', '${U.pB}', 'principal', 'inventory.item.created', 'inventory_item', 'x1', 'secret-hash')`);
    const a = (await views.auditTrail(p1, {})) as Any;
    expect(JSON.stringify(a)).not.toContain("secret-hash");
    expect(a.items.some((x: Any) => x.resource_id === "x1")).toBe(false);
    const b = (await views.auditTrail(pB, {})) as Any;
    expect(b.items.map((x: Any) => x.resource_id)).toEqual(["x1"]);
  });
  it("is closed to a teacher and to a non-member", async () => {
    expect(await failCode(call(rpc, "proc_audit_trail_v1", { p_tenant_id: TA, p_actor: U.teacher, p_scope: "all", p_resource_id: null, p_limit: 10, p_offset: 0 }))).toBe("42501");
    expect(await failCode(call(rpc, "proc_audit_trail_v1", { p_tenant_id: TA, p_actor: U.pB, p_scope: "all", p_resource_id: null, p_limit: 10, p_offset: 0 }))).toBe("42501");
    expect(() => views.auditTrail(teacher, { scope: "payroll" })).toThrow();
  });
  it("can follow one record", async () => {
    const po = await approvedPo([{ item_code: "H-2", qty: 5 }]);
    const r = (await views.auditTrail(p1, { resource_id: po.poId })) as Any;
    expect(r.total).toBeGreaterThanOrEqual(2);
    expect(r.items.every((x: Any) => x.resource_id === po.poId)).toBe(true);
  });
});

describe("capitalizable lines and the dashboard summary", () => {
  it("lists accepted receipt lines until every unit has an asset, then drops them", async () => {
    const po = await approvedPo([{ item_code: "K-1", qty: 3, price: 25_000 }]);
    const g = await grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 3, accepted_qty: 3 }]);
    const lineId = (await one<{ id: string }>(`select id from public.goods_receipt_lines where grn_id=$1`, [g.grn_id])).id;
    const before = (((await views.capitalizableLines(acct)) as Any).items as Any[]).find((x) => x.goods_receipt_line_id === lineId);
    expect(before).toMatchObject({ accepted_units: 3, capitalized_units: 0, item_code: "K-1", unit_price_paise: 25_000 });
    await call(rpc, "fin_asset_capitalize_grn_line_v1", { p_tenant_id: TA, p_actor: U.acct, p_data: { goods_receipt_line_id: lineId, category: "it_hardware", location_label: "Lab" } });
    expect((((await views.capitalizableLines(acct)) as Any).items as Any[]).some((x) => x.goods_receipt_line_id === lineId)).toBe(false);
  });
  it("counts what is waiting on someone", async () => {
    await setMin(0);
    const before = (await views.summary(p1)) as Any;
    await intel.indents.create(desk, { department_name: "Office", purpose: "Chalk", lines: [{ item_name: "Chalk", quantity: 10, estimated_unit_price_paise: 100 }] });
    await intel.purchaseOrders.create(acct, { vendor_id: await vendor(), lines: [{ item_name: "Board", ordered_qty: 1, unit_price_paise: 5_000 }] });
    const after = (await views.summary(p1)) as Any;
    expect(after.indents_pending).toBe(before.indents_pending + 1);
    expect(after.pos_pending).toBe(before.pos_pending + 1);
    expect(Object.keys(after).sort()).toEqual(["adjustments_pending", "audits_pending", "exceptions_pending", "grn_lines_to_capitalize", "indents_pending", "invoices_unmatched", "invoices_unpaid", "pos_open", "pos_open_value_paise", "pos_pending"]);
    expect(((await views.summary(pB)) as Any).indents_pending).toBe(0);
  });
});

describe("document references (Module 25 references, resolved by Module 25)", () => {
  it("refuses a reference that Module 25 will not resolve for this person, and a storage key", async () => {
    const po = await approvedPo([{ item_code: "D-0", qty: 1 }]);
    const base = { entity_type: "purchase_order", entity_id: po.poId, label: "x" };
    await expect(views.documents.add(acct, { ...base, document_ref: "m25:doc:aaaaaaaa-0000-4000-8000-00000000d999" })).rejects.toMatchObject({ status: 422 });
    await expect(views.documents.add(acct, { ...base, document_ref: "tenant-a/po/signed.pdf" })).rejects.toThrow();
    expect(Number((await one<{ n: string }>(`select count(*) n from public.procurement_document_links where entity_id=$1`, [po.poId])).n)).toBe(0);
  });
  it("links a reference to a record in this school, once, and unlinks it without losing the history", async () => {
    const po = await approvedPo([{ item_code: "D-1", qty: 2 }]);
    const body = { entity_type: "purchase_order", entity_id: po.poId, doc_kind: "purchase_order", label: "Signed PO", document_ref: DOC1 };
    const a = (await views.documents.add(acct, body)) as Any;
    const b = (await views.documents.add(acct, body)) as Any;
    expect(b).toMatchObject({ id: a.id, replayed: true });
    const list = (await views.documents.list(acct, { entity_type: "purchase_order", entity_id: po.poId })) as Any;
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ label: "Signed PO", doc_kind: "purchase_order", ref_kind: "m25", available: true });
    expect(JSON.stringify(list.items[0])).not.toMatch(/storage|signed_url|https?:/);
    const rm = (await views.documents.remove(acct, a.id)) as Any;
    expect(rm.removed_at).toBeTruthy();
    expect(((await views.documents.list(acct, { entity_type: "purchase_order", entity_id: po.poId })) as Any).items).toHaveLength(0);
    expect(((await views.documents.remove(acct, a.id)) as Any).replayed).toBe(true);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.procurement_document_links where id=$1`, [a.id])).n)).toBe(1);
    const trail = (await views.auditTrail(p1, { resource_id: po.poId })) as Any;
    expect(trail.items.map((x: Any) => x.action)).toEqual(expect.arrayContaining(["procurement.document_linked", "procurement.document_unlinked"]));
  });
  it("can be linked again after it was removed", async () => {
    const po = await approvedPo([{ item_code: "D-2", qty: 2 }]);
    const body = { entity_type: "purchase_order", entity_id: po.poId, label: "Quote", document_ref: DOC2 };
    const a = (await views.documents.add(desk, body)) as Any;
    await views.documents.remove(desk, a.id);
    const again = (await views.documents.add(desk, body)) as Any;
    expect(again.id).not.toBe(a.id);
    expect(again.replayed).toBeUndefined();
  });
  it("refuses a record from another school, an unknown record, a teacher, and malformed input", async () => {
    const po = await approvedPo([{ item_code: "D-3", qty: 2 }]);
    const body = { entity_type: "purchase_order", entity_id: po.poId, label: "x", document_ref: "tenant-b/stolen.pdf" };
    expect(await failCode(call(rpc, "proc_document_link_add_v1", { p_tenant_id: TB, p_actor: U.pB, p_data: body }))).toBe("P0404");
    expect(await failCode(call(rpc, "proc_document_link_add_v1", { p_tenant_id: TA, p_actor: U.acct, p_data: { ...body, entity_id: "99999999-0000-4000-8000-000000000001" } }))).toBe("P0404");
    expect(await failCode(call(rpc, "proc_document_link_add_v1", { p_tenant_id: TA, p_actor: U.teacher, p_data: body }))).toBe("42501");
    expect(await failCode(call(rpc, "proc_document_link_add_v1", { p_tenant_id: TA, p_actor: U.acct, p_data: { ...body, entity_type: "payroll" } }))).toBe("22023");
    expect(documentLinkInput.safeParse({ ...body, document_ref: "a" }).success).toBe(false);
    expect(documentLinkInput.safeParse({ ...body, extra: 1 }).success).toBe(false);
    expect(await failCode(call(rpc, "proc_document_link_remove_v1", { p_tenant_id: TB, p_actor: U.pB, p_link_id: "99999999-0000-4000-8000-000000000001" }))).toBe("P0404");
  });
  it("cannot remove another school's link", async () => {
    const po = await approvedPo([{ item_code: "D-4", qty: 2 }]);
    const a = (await views.documents.add(acct, { entity_type: "purchase_order", entity_id: po.poId, label: "x", document_ref: DOC1 })) as Any;
    expect(await failCode(call(rpc, "proc_document_link_remove_v1", { p_tenant_id: TB, p_actor: U.pB, p_link_id: a.id }))).toBe("P0404");
  });
  it("the table is closed to the public and to a signed-in user outside the office roles", async () => {
    const r = await one<{ rls: boolean; forced: boolean }>(`select relrowsecurity rls, relforcerowsecurity forced from pg_class where oid = 'public.procurement_document_links'::regclass`);
    expect(r).toEqual({ rls: true, forced: true });
    const grants = await q<{ grantee: string; privilege_type: string }>(`select grantee, privilege_type from information_schema.role_table_grants where table_name='procurement_document_links' and grantee in ('anon','authenticated','public')`);
    expect(grants.filter((g) => g.privilege_type !== "SELECT")).toEqual([]);
    expect(grants.some((g) => g.grantee === "anon")).toBe(false);
  });
});

describe("notifications go out as Module 18 events, never as messages", () => {
  it("an indent asks the principals (not the author) to review it, once", async () => {
    await setMin(0);
    const before = (await events()).length;
    const indent = (await intel.indents.create(desk, { department_name: "Science", purpose: "Beakers for the lab", lines: [{ item_name: "Beaker", quantity: 20, estimated_unit_price_paise: 4000 }] })) as Any;
    const ev = (await events()).slice(before);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.idempotency_key).toBe(`m17:indent_pending:${indent.id}`);
    expect(ev[0]!.payload).toMatchObject({ schema_version: 1, template_key: NOTIFY_TEMPLATES.indentPending, category: "transactional", source: "inventory_procurement" });
    const ids = (ev[0]!.payload.recipients as Any[]).map((r) => r.id).sort();
    expect(ids).toEqual([U.p1, U.p2].sort());
    expect((ev[0]!.payload.recipients as Any[]).every((r) => r.kind === "user")).toBe(true);
    expect(ev[0]!.payload.variables).toMatchObject({ department: "Science" });
    // only pending events exist: nothing was sent by this module
    expect(Number((await one<{ n: string }>(`select count(*) n from public.domain_events where event_type='comms.notify.requested' and status <> 'pending'`)).n)).toBe(0);
  });
  it("the principal who decides it tells the person who raised it, and does not notify themself", async () => {
    await setMin(0);
    const indent = (await intel.indents.create(desk, { department_name: "Art", purpose: "Paper for the art room", lines: [{ item_name: "Paper", quantity: 5, estimated_unit_price_paise: 100 }] })) as Any;
    const n0 = (await events()).length;
    await intel.indents.decide(p1, indent.id, {});
    const ev = (await events()).slice(n0);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload.template_key).toBe(NOTIFY_TEMPLATES.indentDecided);
    expect(ev[0]!.payload.recipients).toEqual([{ kind: "user", id: U.desk }]);
    expect(ev[0]!.payload.variables).toMatchObject({ decision: "approve" });
  });
  it("a rejected delivery asks the principals to look; a clean delivery asks nobody", async () => {
    const po = await approvedPo([{ item_code: "N-1", qty: 10 }]);
    const n0 = (await events()).length;
    await grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 5, accepted_qty: 5 }]);
    expect((await events()).length).toBe(n0);
    await grn(po.poId, [{ po_line_id: po.lines[0]!.id, received_qty: 5, accepted_qty: 3, rejected_qty: 2, rejection_reason: "torn" }]);
    const ev = (await events()).slice(n0);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toMatchObject({ template_key: NOTIFY_TEMPLATES.grnRejection, variables: { rejected_qty: 2 } });
  });
  it("a replayed receipt does not notify twice", async () => {
    const po = await approvedPo([{ item_code: "N-2", qty: 10 }]);
    const body = [{ po_line_id: po.lines[0]!.id, received_qty: 4, accepted_qty: 2, rejected_qty: 2, rejection_reason: "wet" }];
    const n0 = (await events()).length;
    await grn(po.poId, body, { idempotency_key: "n-2" });
    await grn(po.poId, body, { idempotency_key: "n-2" });
    expect((await events()).length - n0).toBe(1);
  });
  it("a purchase order asks the principals to approve and tells its author once approved", async () => {
    await setMin(0);
    const n0 = (await events()).length;
    const po = (await intel.purchaseOrders.create(acct, { vendor_id: await vendor(), lines: [{ item_name: "Desk", ordered_qty: 2, unit_price_paise: 9_000 }] })) as Any;
    await intel.purchaseOrders.approve(p1, po.id, {});
    const ev = (await events()).slice(n0);
    expect(ev.map((e) => e.payload.template_key)).toEqual([NOTIFY_TEMPLATES.poPending, NOTIFY_TEMPLATES.poApproved]);
    expect(ev[0]!.payload.recipients.map((r: Any) => r.id).sort()).toEqual([U.p1, U.p2].sort());
    expect(ev[1]!.payload.recipients).toEqual([{ kind: "user", id: U.acct }]);
  });
  it("only flat strings and numbers are forwarded; people from another school or inactive are never addressed", async () => {
    await db.exec(`update public.tenant_memberships set status='suspended' where tenant_id='${TA}' and user_id='${U.p2}'`);
    const out = await notify(rpc, { tenantId: TA, template: NOTIFY_TEMPLATES.exceptionPending, roles: ["principal"], userIds: [U.pB], dedupeKey: "t-sanitise", variables: { ok: "yes", n: 3, nested: { a: 1 } as never, list: [1] as never, gone: null } });
    expect(out).toMatchObject({ emitted: true, recipients: 1 });
    const ev = (await events()).find((e) => e.idempotency_key === "m17:t-sanitise")!;
    expect(ev.payload.recipients).toEqual([{ kind: "user", id: U.p1 }]);
    expect(ev.payload.variables).toEqual({ ok: "yes", n: 3 });
    await db.exec(`update public.tenant_memberships set status='active' where tenant_id='${TA}' and user_id='${U.p2}'`);
  });
  it("says so when there is nobody to tell, refuses a bad template key, and never throws into the caller", async () => {
    expect(await notify(rpc, { tenantId: TA, template: NOTIFY_TEMPLATES.poPending, roles: ["driver"], dedupeKey: "t-nobody" })).toMatchObject({ emitted: false, recipients: 0 });
    const errors: unknown[] = [];
    expect(await notify(rpc, { tenantId: TA, template: "Bad Key" as never, roles: ["principal"], dedupeKey: "t-bad", onError: (e) => errors.push(e) })).toBeNull();
    expect(errors).toHaveLength(1);
    expect(await failCode(call(rpc, "proc_notify_v1", { p_tenant_id: TA, p_template_key: "ok.key", p_roles: ["principal"], p_user_ids: null, p_exclude_user: null, p_variables: {}, p_dedupe_key: "" }))).toBe("22023");
  });
  it("the new functions are not callable by the public or a signed-in user", async () => {
    const rows = await q<{ proname: string; anon: boolean; authed: boolean }>(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') authed
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname in ('proc_grns_list_v1','proc_audit_trail_v1','asset_capitalizable_lines_v1','proc_summary_v1','proc_document_link_add_v1','proc_document_link_remove_v1','proc_document_links_list_v1','proc_notify_v1')`);
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r.anon || r.authed)).toEqual([]);
  });
});
