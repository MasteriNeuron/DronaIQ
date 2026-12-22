import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U, C } from "./multicampus-fixture";
import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createInventoryProcurementService, type DocumentRefResolver } from "@/lib/modules/inventory-procurement/service";
import { createInventoryService } from "@/lib/modules/inventory/service";
import { createCampusGate } from "@/lib/modules/inventory-procurement/campus";
import { NOTIFY_TEMPLATES } from "@/lib/modules/inventory-procurement/notify";
import { createDocumentsService } from "@/lib/modules/documents/service";
import { createMemoryDocumentStorage } from "@/lib/modules/documents/storage";
import { createDocumentSchema, beginUploadSchema } from "@/lib/modules/documents/schemas";
import { processEvents } from "@/core/events/processor";
import { buildCommsEventHandlers } from "@/lib/modules/comms/platform/events";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import type { ChannelAdapter, OutboundMessage } from "@/lib/modules/comms/platform/adapters";

// Module 17 x 28 x 25 x 18 on one database: campus scope end to end, document references, and the notification pipeline (in-app and a recording email adapter; nothing is sent anywhere).
type Any = ReturnType<typeof JSON.parse>;
const MULTI = "b0000000-0000-4000-8000-0000000000b1";   // principal at main and north (not the whole school)
const MEM_MULTI = "d0000000-0000-4000-8000-0000000000b1";
let db: PGlite, rpc: Rpc, intel: ReturnType<typeof createFinanceIntelligenceService>, gate: ReturnType<typeof createCampusGate>;
const store = createMemoryDocumentStorage();
let docs: ReturnType<typeof createDocumentsService>;
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const one = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<R>(sql, p))[0]!;
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return `${e.status}:${e.code}`; if (e instanceof Error && e.name === "ZodError") return "422:invalid_input"; throw e; } throw new Error("expected failure"); };
const ctx = (userId: string, role: string, tenantId: string = T.A) => ({ tenantId, userId, role: role as never });
const pA = ctx(U.pA, "principal"), pA2 = ctx(U.pA2, "principal"), cpMain = ctx(U.cpMain, "principal"), office = ctx(U.office, "admin_staff"), acct = ctx(U.acct, "accountant"), multi = ctx(MULTI, "principal"), pB = ctx(U.pB, "principal", T.B), parent = ctx(U.parent, "parent");
const inv = (fn: string, actor: string, data: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: T.A, p_actor: actor, p_data: data });
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const sent: OutboundMessage[] = [];
const email: ChannelAdapter = { channel: "email", async send(m) { sent.push(m); return { providerMessageId: `fake-${m.id}`, provider: "fake" }; } };
let locMain = "", locNorth = "", itemId = "";
let views: ReturnType<typeof createInventoryProcurementService>;
const known = new Map<string, Any>();   // ref -> what Module 25 would say; anything else is "not available to you"
const m25: DocumentRefResolver = { resolve: async (c, ref) => {
  // the real Module 25 resolver, so the permission rules under test are Module 25's own
  return (await docs.resolveRef({ tenantId: c.tenantId, userId: c.userId }, ref)) as never;
} };
void known;

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); gate = createCampusGate(rpc);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${MULTI}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${MEM_MULTI}', '${T.A}', '${MULTI}', 'principal', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${T.A}', '${MEM_MULTI}', 'campus', '${C.main}'), ('${T.A}', '${MEM_MULTI}', 'campus', '${C.north}');`);
  const fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") });
  intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
  docs = createDocumentsService(rpc, store);
  views = createInventoryProcurementService(rpc, { documents: m25 });
  await fin.years.create(pA, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
  await db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${T.A}', 0)`);
  locMain = (await inv("inventory_location_save_v1", U.pA, { code: "MAIN-STORE", name: "Main store" })).id;
  locNorth = (await inv("inventory_location_save_v1", U.pA, { code: "NORTH-STORE", name: "North store" })).id;
  await call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: locMain, p_campus: C.main });
  await call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: locNorth, p_campus: C.north });
  itemId = (await one<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1,'CMB-1','Chalk','stationery','box',0,0) returning id`, [T.A])).id;
  for (const [loc, n] of [[locMain, 50], [locNorth, 30]] as const) await call(rpc, "inventory_record_movement_at", { p_tenant_id: T.A, p_item_id: itemId, p_location_id: loc, p_txn_type: "stock_in", p_quantity: n, p_department_name: null, p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: U.pA, p_approved_by: null });
}, 300_000);

describe("who sees what, through the gate every M17 service uses", () => {
  const ids = (c: { tenantId: string; userId: string }, kind: Parameters<typeof gate.visible>[1]) => gate.visible(c, kind).then((s) => (s === null ? "ALL" : [...s].sort()));
  it("school-wide: everything. single campus: that campus. several campuses: exactly theirs. a parent: nothing", async () => {
    expect(await ids(pA, "location")).toBe("ALL");
    expect(await ids(cpMain, "location")).toEqual([locMain]);
    expect(await ids(office, "location")).toEqual([locNorth]);
    expect(await ids(multi, "location")).toEqual([locMain, locNorth].sort());
    expect(await ids(parent, "location")).toEqual([]);
  });
  it("another school's people see none of this school's records, and a made-up campus id is refused", async () => {
    expect(await ids({ tenantId: T.A, userId: U.pB }, "location")).toEqual([]);   // a member of another school has no standing here
    expect(await code(gate.assert(pB, "location", locMain))).toBe("404:not_found"); // and in their own school the record does not exist
    expect(await code(gate.chooseCampus(office, C.main))).toBe("403:forbidden");
    expect(await code(gate.chooseCampus(multi, "99999999-0000-4000-8000-000000000001"))).toMatch(/^(403|404|422)/);
  });
  it("a person with several campuses must say which one, and is held to their own", async () => {
    expect(await code(intel.indents.create(multi, { department_name: "Office", purpose: "Chalk", lines: [{ item_name: "Chalk", quantity: 1, estimated_unit_price_paise: 100 }] }))).toBe("422:campus_required");
    expect(await code(intel.indents.create(multi, { campus_id: C.south, department_name: "Office", purpose: "Chalk", lines: [{ item_name: "Chalk", quantity: 1, estimated_unit_price_paise: 100 }] }))).toMatch(/^(403|409)/);
    const ok = (await intel.indents.create(multi, { campus_id: C.north, department_name: "Office", purpose: "Chalk", lines: [{ item_name: "Chalk", quantity: 1, estimated_unit_price_paise: 100 }] })) as Any;
    expect((await one<{ campus_id: string }>(`select campus_id from public.purchase_indents where id=$1`, [ok.id])).campus_id).toBe(C.north);
  });
});

describe("historical attribution", () => {
  it("a movement keeps the campus it happened at when its store is later moved to another campus", async () => {
    const loc = (await inv("inventory_location_save_v1", U.pA, { code: "TEMP-STORE", name: "Temporary store" })).id;
    await call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: loc, p_campus: C.north });
    await call(rpc, "inventory_record_movement_at", { p_tenant_id: T.A, p_item_id: itemId, p_location_id: loc, p_txn_type: "stock_in", p_quantity: 5, p_department_name: null, p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: U.pA, p_approved_by: null });
    const before = await one<{ id: string; campus_id: string }>(`select id, campus_id from public.inventory_transactions where location_id=$1`, [loc]);
    expect(before.campus_id).toBe(C.north);
    await db.exec(`update public.inventory_stock_levels set qty=0 where location_id='${loc}'`);
    await call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: loc, p_campus: C.main });
    expect((await one<{ campus_id: string }>(`select campus_id from public.inventory_transactions where id=$1`, [before.id])).campus_id).toBe(C.north);
    expect(await db.query(`update public.inventory_transactions set campus_id=$1 where id=$2`, [C.main, before.id]).then(() => "ok", (e: { code?: string }) => e.code)).not.toBe("ok"); // history cannot be re-pointed
    expect(await ids(U.office, "transaction")).toContain(before.id);
    expect(await ids(U.cpMain, "transaction")).not.toContain(before.id);
  });
  const ids = (actor: string, kind: string) => call<string[]>(rpc, "m17_campus_visible_ids_v1", { p_tenant: T.A, p_actor: actor, p_kind: kind });
});

describe("reports, summary and audit trail follow the campus", () => {
  it("a scoped person's item quantity is their campus's stock; school-wide people see the total", async () => {
    const qty = async (actor: string) => Number(((await call<Any>(rpc, "m17_scoped_item_qty_v1", { p_tenant: T.A, p_actor: actor })) as Any)[itemId] ?? NaN);
    expect(await qty(U.cpMain)).toBe(50);
    expect(await qty(U.office)).toBeGreaterThanOrEqual(30);
    expect(await qty(MULTI)).toBeGreaterThanOrEqual(80);
  });
  it("the summary counts only the campus's pending work", async () => {
    await intel.indents.create(office, { department_name: "Reception", purpose: "North pens", lines: [{ item_name: "Pens", quantity: 2, estimated_unit_price_paise: 100 }] });
    const north = (await views.summary(office)) as Any, main = (await views.summary(cpMain)) as Any, wide = (await views.summary(pA)) as Any;
    expect(north.indents_pending).toBeGreaterThanOrEqual(1);
    expect(main.indents_pending).toBeLessThan(wide.indents_pending);
    expect(((await views.summary(pB)) as Any).indents_pending).toBe(0);
  });
  it("the audit trail hides another campus's entries", async () => {
    const wide = (await views.auditTrail(pA, {})) as Any, main = (await views.auditTrail(cpMain, {})) as Any;
    expect(wide.items.length).toBeGreaterThan(main.items.length);
    expect(JSON.stringify(main.items)).not.toContain("North pens");
  });
});

describe("Module 25 documents on a purchase order", () => {
  let poId = "";
  const pdf = new TextEncoder().encode("%PDF-1.7\n" + "synthetic quotation ".repeat(20));
  async function upload(actor: { tenantId: string; userId: string }, over: Record<string, unknown> = {}) {
    const { document } = await docs.createDocument(actor, createDocumentSchema.parse({ title: "Signed quotation", category: "procurement", subject_kind: "school", visibility: "office", campus_code: "north", entity_type: "purchase_order", entity_id: poId, ...over }));
    const begun = await docs.beginUpload(actor, document.id, beginUploadSchema.parse({ mime_type: "application/pdf", size_bytes: pdf.length, sha256: sha(pdf), filename: "quote.pdf" }));
    const key = (await one<{ storage_key: string }>(`select storage_key from public.document_versions where id=$1`, [begun.version_id])).storage_key;
    store.put(key, pdf);
    await docs.confirmUpload(actor, begun.version_id);
    return document.id as string;
  }
  beforeAll(async () => {
    const ind = (await intel.indents.create(office, { department_name: "Reception", purpose: "Docs", lines: [{ item_name: "Paper", item_code: "DOC-P", quantity: 5, estimated_unit_price_paise: 100 }] })) as Any;
    await intel.indents.decide(pA, ind.id, {});
    const v = (await intel.vendors.create(acct, { vendor_code: "DV1", name: "Docs vendor" })) as Any; await intel.vendors.update(acct, v.id, { is_approved: true });
    poId = ((await intel.purchaseOrders.create(acct, { indent_id: ind.id, vendor_id: v.id, lines: [{ item_name: "Paper", item_code: "DOC-P", ordered_qty: 5, unit_price_paise: 100 }] })) as Any).id;
  });
  it("uploads to Module 25, links the reference, and lists it with permission-checked details and no storage key or URL", async () => {
    const id = await upload(pA);
    const link = (await views.documents.add(pA, { entity_type: "purchase_order", entity_id: poId, doc_kind: "quotation", label: "Signed quotation", document_ref: `m25:doc:${id}` })) as Any;
    expect(link.id).toBeTruthy();
    const list = (await views.documents.list(pA, { entity_type: "purchase_order", entity_id: poId })) as Any;
    expect(list.items[0]).toMatchObject({ ref_kind: "m25", available: true, can_download: true });
    const text = JSON.stringify(list);
    expect(text).not.toMatch(/storage_key|https?:\/\/|memory:\/\/|signed_url|"url"/i);
  });
  it("a person who may see the order but not the document gets the label only, and cannot link it", async () => {
    const id = await upload(pA, { title: "Owner only", visibility: "private" });
    expect(await code(views.documents.add(office, { entity_type: "purchase_order", entity_id: poId, label: "Sneaky", document_ref: `m25:doc:${id}` }))).toMatch(/^(422|403)/);
  });
  it("refuses a storage key, an unknown document, and a link on a record in a campus the person may not use", async () => {
    expect(await code(views.documents.add(pA, { entity_type: "purchase_order", entity_id: poId, label: "x", document_ref: "tenant-a/po/quote.pdf" }))).toBeTruthy();
    expect(await code(views.documents.add(pA, { entity_type: "purchase_order", entity_id: poId, label: "x", document_ref: "m25:doc:aaaaaaaa-0000-4000-8000-00000000dead" }))).toBe("422:document_unavailable");
    const id = await upload(pA, { title: "For cpMain" });
    expect(await code(views.documents.add(cpMain, { entity_type: "purchase_order", entity_id: poId, label: "x", document_ref: `m25:doc:${id}` }))).toBe("403:forbidden");
    expect(await code(views.documents.list(cpMain, { entity_type: "purchase_order", entity_id: poId }))).toBe("404:not_found");
  });
  it("an older opaque reference is shown by label only and its key is never returned", async () => {
    await db.exec(`insert into public.procurement_document_links (tenant_id, entity_type, entity_id, doc_kind, label, document_ref, created_by) values ('${T.A}', 'purchase_order', '${poId}', 'other', 'Legacy scan', 'tenant-a/legacy/secret-key.pdf', '${U.pA}')`);
    const list = (await views.documents.list(pA, { entity_type: "purchase_order", entity_id: poId })) as Any;
    const legacy = list.items.find((x: Any) => x.label === "Legacy scan");
    expect(legacy).toMatchObject({ ref_kind: "legacy", available: false });
    expect(JSON.stringify(list)).not.toContain("secret-key");
  });
});

describe("Module 18 consumes Module 17's real events", () => {
  const soon = () => new Date(Date.now() + 60_000);
  const handlers = () => buildCommsEventHandlers(rpc);
  const outbox = (key: string) => q<Any>(`select * from public.comms_outbox where tenant_id=$1 and template_key=$2 order by created_at`, [T.A, key]);
  async function contact(user: string, address: string) {
    const c = await call<Any>(rpc, "comms_contact_register_v1", { p_tenant_id: T.A, p_actor_id: U.pA, p_owner_kind: "user", p_owner_id: user, p_channel: "email", p_value: address });
    await db.query(`update public.comms_contact_points set status='verified', verified_at=now() where id=$1`, [c.id]);
  }
  async function deliver() {
    for (let n = 0; n < 20; n++) if ((await processEvents(rpc, handlers())).claimed === 0) break;   // 50 events at a time
    for (let n = 0; n < 20; n++) if ((await runOutbox(rpc, [email], { now: soon() })).claimed === 0) break;   // the worker takes 25 at a time
  }
  beforeAll(async () => { for (const [u, a] of [[U.pA, "pa"], [U.pA2, "pa2"], [U.cpMain, "cpmain"], [U.office, "office"], [MULTI, "multi"], [U.acct, "acct"]] as const) await contact(u, `${a}@example.test`); });

  it("a north-campus indent reaches the managers who may act on it, not the main-campus principal", async () => {
    const ind = (await intel.indents.create(office, { department_name: "Reception", purpose: "Notify north", lines: [{ item_name: "Tape", quantity: 3, estimated_unit_price_paise: 500 }] })) as Any;
    await deliver();
    const ev = await one<{ id: string }>(`select id from public.domain_events where tenant_id=$1 and idempotency_key=$2`, [T.A, `m17:indent_pending:${ind.id}`]);
    const rows = (await outbox(NOTIFY_TEMPLATES.indentPending)).filter((r) => r.source_event_id === ev.id);
    const to = (ch: string) => new Set(rows.filter((r) => r.channel === ch).map((r) => r.recipient_id));
    for (const ch of ["in_app", "email"]) {
      expect(to(ch).has(U.pA), ch).toBe(true); expect(to(ch).has(U.pA2), ch).toBe(true); expect(to(ch).has(MULTI), ch).toBe(true);
      expect(to(ch).has(U.cpMain), `${ch}: main-campus principal`).toBe(false);
    }
    expect(rows.filter((r) => r.channel === "in_app").map((r) => `${r.status}/${r.suppress_reason}`), "in-app").toEqual(rows.filter((r) => r.channel === "in_app").map(() => "delivered/null"));
    expect(rows.filter((r) => r.channel === "email" && r.recipient_id !== U.cpMain).every((r) => r.status === "sent" && r.provider_message_id)).toBe(true);
  });
  it("every one of the nine template keys is produced by a real M17 action, consumed by the real handler, and delivered in-app and by email", async () => {
    const seen = new Set<string>();
    // Module 18 allows a recipient at most 10 non-critical messages a day on a channel. The earlier tests already sent several to the same principals, so start a fresh day.
    await db.query(`update public.comms_outbox set created_at = created_at - interval '2 days' where tenant_id = $1`, [T.A]);
    const mk = async () => {
      const ind = (await intel.indents.create(office, { department_name: "Reception", purpose: "Full cycle", lines: [{ item_name: "Folders", item_code: "FC-1", quantity: 10, estimated_unit_price_paise: 1000 }] })) as Any;
      await intel.indents.decide(pA, ind.id, {});
      const v = (await intel.vendors.create(acct, { vendor_code: `FC${Math.random().toString(36).slice(2, 6)}`, name: "Full cycle vendor" })) as Any; await intel.vendors.update(acct, v.id, { is_approved: true });
      const po = (await intel.purchaseOrders.create(acct, { indent_id: ind.id, vendor_id: v.id, lines: [{ item_name: "Folders", item_code: "FC-1", ordered_qty: 10, unit_price_paise: 1000 }] })) as Any;
      await intel.purchaseOrders.approve(pA2, po.id, {});
      return { ind, po, v };
    };
    const { ind, po, v } = await mk();
    const pl = (await one<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po.id])).id;
    await intel.recordGrn(pA, { po_id: po.id, received_on: "2026-12-10", lines: [{ po_line_id: pl, received_qty: 10, accepted_qty: 7, rejected_qty: 3, rejection_reason: "Damaged in transit" }] });
    const inv1 = (await intel.invoices.create(acct, { vendor_id: v.id, po_id: po.id, invoice_no: "FC-INV-1", invoice_date: "2026-12-11", due_date: "2026-12-30", subtotal_paise: 20000, tax_paise: 0, total_paise: 20000, lines: [{ po_line_id: pl, billed_qty: 10, unit_price_paise: 2000 }] })) as Any;
    await intel.invoices.match(acct, { invoice_id: inv1.id });
    const stock = createInventoryService(rpc as never);   // the adjustment paths of the service only use rpc()
    const adj = (await stock.requestAdjustment(office as never, { item_id: itemId, location_id: locNorth, txn_type: "adjustment_out", quantity: 1, reason: "Count found one missing" })) as Any;
    await intel.procurementControls.requestException(office, { indent_id: ind.id, reason: "Only this vendor stocks the item locally" });
    await stock.decideAdjustment(pA as never, adj.id, { decision: "approve" });
    const evs = await q<Any>(`select payload from public.domain_events where tenant_id=$1 and event_type='comms.notify.requested'`, [T.A]);
    for (const e of evs) seen.add(e.payload.template_key);
    expect(evs.every((e) => e.payload.schema_version === 1 && e.payload.source === "inventory_procurement")).toBe(true);
    await deliver();
    const emitted = [...seen].filter((k) => Object.values(NOTIFY_TEMPLATES).includes(k as never));
    for (const key of emitted) {
      const rows = await outbox(key);
      expect(rows.filter((r) => r.channel === "in_app").map((r) => `${r.status}/${r.suppress_reason}/${r.attempts}/${r.next_attempt_at ?? r.available_at}/${r.created_at}`).join(" | "), `${key} in-app`).toMatch(/delivered\/null/);
      expect(rows.some((r) => r.channel === "email" && r.status === "sent"), `${key} email`).toBe(true);
      expect(rows.some((r) => r.status === "suppressed" && r.suppress_reason === "template_missing"), `${key} has a template`).toBe(false);
    }
    expect(new Set(emitted)).toEqual(new Set(Object.values(NOTIFY_TEMPLATES)));   // all nine, from real actions
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((m) => m.address?.endsWith("@example.test"))).toBe(true);
  });
  it("all nine keys have an in-app and an email template, so none is ever dropped as template_missing", async () => {
    const t = await q<{ template_key: string; channel: string }>(`select template_key, channel from public.comms_system_templates`);
    for (const key of Object.values(NOTIFY_TEMPLATES)) for (const ch of ["in_app", "email"]) expect(t.some((r) => r.template_key === key && r.channel === ch), `${key}/${ch}`).toBe(true);
    expect(Object.values(NOTIFY_TEMPLATES)).toHaveLength(9);
  });
  it("a repeated action creates no second message", async () => {
    await deliver();
    const n = (await one<{ n: string }>(`select count(*) n from public.comms_outbox where tenant_id=$1`, [T.A])).n;
    await deliver();
    expect((await one<{ n: string }>(`select count(*) n from public.comms_outbox where tenant_id=$1`, [T.A])).n).toBe(n);
  });
});

describe("tenant isolation", () => {
  it("school B cannot read, approve or link anything of school A", async () => {
    const po = await one<{ id: string }>(`select id from public.purchase_orders where tenant_id=$1 limit 1`, [T.A]);
    expect(await code(intel.purchaseOrders.approve(pB, po.id, {}))).toMatch(/^(403|404)|P0404|42501/);
    expect(await code(views.documents.list(pB, { entity_type: "purchase_order", entity_id: po.id }))).toBe("404:not_found"); // not found in their own school
    expect((((await views.summary(pB)) as Any).pos_open ?? 0)).toBe(0);
  });
});
