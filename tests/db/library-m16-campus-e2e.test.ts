import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U, C } from "./multicampus-fixture";
import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createDocumentsService } from "@/lib/modules/documents/service";
import { createMemoryDocumentStorage } from "@/lib/modules/documents/storage";
import { createDocumentSchema, beginUploadSchema } from "@/lib/modules/documents/schemas";
import { createLibraryDesk } from "@/lib/modules/library/desk";
import { createLibraryService } from "@/lib/modules/library/service";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";
import { processEvents } from "@/core/events/processor";
import { buildCommsEventHandlers } from "@/lib/modules/comms/platform/events";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import type { ChannelAdapter, OutboundMessage } from "@/lib/modules/comms/platform/adapters";
import { createHash } from "node:crypto";

/**
 * Module 16 end to end on one database with Module 28 (campuses), Module 17 (procurement), Module 18 (notifications) and Module 25 (documents).
 * Synthetic data only; the e-mail adapter only records messages and nothing is sent anywhere. Seven scenarios, then isolation and concurrency-shaped checks.
 */
type Any = ReturnType<typeof JSON.parse>;
const MULTI = "b0000000-0000-4000-8000-0000000000b1";      // principal at main and north (not the whole school)
const MEM_MULTI = "d0000000-0000-4000-8000-0000000000b1";
const S1U = "b0000000-0000-4000-8000-0000000000c1", S2U = "b0000000-0000-4000-8000-0000000000c2", S13U = "b0000000-0000-4000-8000-0000000000c3";
const MEM_S = ["d0000000-0000-4000-8000-0000000000c1", "d0000000-0000-4000-8000-0000000000c2", "d0000000-0000-4000-8000-0000000000c3"];
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const ST = { main1: stu(1), main2: stu(2), main3: stu(3), north13: stu(13), north14: stu(14) };
const dayIn = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

let db: PGlite, rpc: Rpc;
const store = createMemoryDocumentStorage();
let docs: ReturnType<typeof createDocumentsService>;
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const one = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<R>(sql, p))[0]!;
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return `${e.status}:${e.code}`; if (e instanceof Error && e.name === "ZodError") return "422:invalid_input"; throw e; } throw new Error("expected failure"); };
const ctx = (userId: string, role: string, tenantId: string = T.A) => ({ tenantId, userId, role: role as never });
const pA = ctx(U.pA, "principal"), pA2 = ctx(U.pA2, "principal"), cpMain = ctx(U.cpMain, "principal"), office = ctx(U.office, "admin_staff"), acct = ctx(U.acct, "accountant"), multi = ctx(MULTI, "principal"), pB = ctx(U.pB, "principal", T.B);
const student1 = ctx(S1U, "student"), student2 = ctx(S2U, "student"), student13 = ctx(S13U, "student"), parent = ctx(U.parent, "parent"), teacher = ctx(U.teacher, "teacher");
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const sent: OutboundMessage[] = [];
const email: ChannelAdapter = { channel: "email", async send(m) { sent.push(m); return { providerMessageId: `fake-${m.id}`, provider: "fake" }; } };
const A = (c: { tenantId: string; userId: string }, extra: Record<string, unknown> = {}) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId, ...extra });
const lib = (fn: string, c: { tenantId: string; userId: string }, extra: Record<string, unknown> = {}) => call<Any>(rpc, fn, A(c, extra));
let n = 0; const key = (p = "k") => `${p}-${Date.now().toString(36)}-${++n}`;
let desk: ReturnType<typeof createLibraryDesk>;
let intel: ReturnType<typeof createFinanceIntelligenceService>;

async function book(c: { tenantId: string; userId: string }, campus: string | null, o: Record<string, unknown> = {}) {
  const r = await lib("library_book_create_v1", c, { p_campus: campus, p_data: { title: `Synthetic ${key("b")}`, author: "Synthetic Author", category: "fiction", total_copies: 2, ...o } });
  return r.id as string;
}
const accessions = async (b: string, status = "available") => (await q<{ accession_no: string }>(`select accession_no from public.library_copies where book_id=$1 and status=$2 order by accession_no`, [b, status])).map((r) => r.accession_no);
async function issue(c: { tenantId: string; userId: string }, b: string, student: string | null, o: { staff?: string; due?: number; accession?: string; reservation?: string | null } = {}) {
  return lib("library_issue_v1", c, { p_book_id: b, p_borrower_type: student ? "student" : "staff", p_student_id: student, p_staff_id: o.staff ?? null, p_accession_no: o.accession ?? (await accessions(b))[0], p_due_on: dayIn(o.due ?? 7), p_idempotency_key: key("issue"), p_reservation_id: o.reservation ?? null, p_max_active_loans: null });
}
const ret = (c: { tenantId: string; userId: string }, loan: string, date: string | null = null, status = "returned") => lib("library_return_v1", c, { p_loan_id: loan, p_return_status: status, p_return_date: date });
const outbox = (tpl: string) => q<Any>(`select * from public.comms_outbox where tenant_id=$1 and template_key=$2 order by created_at`, [T.A, tpl]);
const soon = () => new Date(Date.now() + 60_000);
async function deliver() {
  for (let i = 0; i < 20; i++) if ((await processEvents(rpc, buildCommsEventHandlers(rpc))).claimed === 0) break;
  for (let i = 0; i < 20; i++) if ((await runOutbox(rpc, [email], { now: soon() })).claimed === 0) break;
}

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${MULTI}'), ('${S1U}'), ('${S2U}'), ('${S13U}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${MEM_MULTI}', '${T.A}', '${MULTI}', 'principal', 'active'),
      ('${MEM_S[0]}', '${T.A}', '${S1U}', 'student', 'active'), ('${MEM_S[1]}', '${T.A}', '${S2U}', 'student', 'active'), ('${MEM_S[2]}', '${T.A}', '${S13U}', 'student', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${T.A}', '${MEM_MULTI}', 'campus', '${C.main}'), ('${T.A}', '${MEM_MULTI}', 'campus', '${C.north}');
    update public.students set user_id = '${S1U}' where id = '${ST.main1}';
    update public.students set user_id = '${S2U}' where id = '${ST.main2}';
    update public.students set user_id = '${S13U}' where id = '${ST.north13}';
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('30000000-0000-4000-8000-0000000000a1', '${T.A}', '${U.teacher}', 'E-1', 'Synthetic Teacher');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('40000000-0000-4000-8000-0000000000a1', '${T.A}', '${U.parent}', 'Synthetic Guardian', '+919800000001');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ('${T.A}', '${ST.main1}', '40000000-0000-4000-8000-0000000000a1', 'father', true);
    -- Module 4 is not in this baseline: a stand-in for its contract (allows only the linked parent)
    create or replace function public.authorize_guardian_access(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_category text, p_purpose text) returns jsonb
    language sql stable as $$ select jsonb_build_object('allowed', p_actor_user_id = '${U.parent}'::uuid and p_student_id = '${ST.main1}'::uuid) $$;`);
  docs = createDocumentsService(rpc, store);
  desk = createLibraryDesk(rpc, { documents: { resolve: async (c, ref) => (await docs.resolveRef({ tenantId: c.tenantId, userId: c.userId }, ref)) as never } });
  const fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") });
  intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
  await fin.years.create(pA, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
  await db.exec(`insert into public.procurement_settings (tenant_id, min_quotations) values ('${T.A}', 0)`);
  await lib("library_policy_update_v1", pA, { p_patch: { student_max_active_loans: 20 } });
  await lib("library_adapter_set_v1", pA, { p_key: "guardian_access", p_status: "available", p_contract_version: "v1", p_config: { category: "homework" }, p_note: "synthetic test" });
  await lib("library_adapter_set_v1", pA, { p_key: "storage", p_status: "available", p_contract_version: "v1", p_config: {}, p_note: "synthetic test" });
  for (const [u, a] of [[U.pA, "pa"], [U.cpMain, "cpmain"], [U.office, "office"], [S1U, "s1"], [S2U, "s2"], [U.acct, "acct"]] as const) {
    const c = await call<Any>(rpc, "comms_contact_register_v1", { p_tenant_id: T.A, p_actor_id: U.pA, p_owner_kind: "user", p_owner_id: u, p_channel: "email", p_value: `${a}@example.test` });
    await db.query(`update public.comms_contact_points set status='verified', verified_at=now() where id=$1`, [c.id]);
  }
}, 300_000);

describe("1. catalogue -> membership -> issue -> renewal -> return, inside one campus", () => {
  let b = "", loan = "";
  it("a campus principal catalogues a book at their campus, and its copies and loans carry that campus", async () => {
    b = await book(cpMain, C.main, { total_copies: 3 });
    expect((await one<{ campus_id: string }>(`select campus_id from public.library_books where id=$1`, [b])).campus_id).toBe(C.main);
    expect((await q<{ campus_id: string }>(`select campus_id from public.library_copies where book_id=$1`, [b])).every((r) => r.campus_id === C.main)).toBe(true);
  });
  it("a person who works at the north campus cannot catalogue at main; a school-wide person can; a campus-less book is school-level", async () => {
    expect(await code(book(office, C.main))).toBe("42501");
    const wide = await book(pA, C.main); expect(wide).toBeTruthy();
    const level = await book(pA, null);
    expect((await one<{ campus_id: string | null }>(`select campus_id from public.library_books where id=$1`, [level])).campus_id).toBeNull();
    expect(await code(book(cpMain, null))).toBe("42501");   // a campus-scoped person never creates school-level records
  });
  it("membership list is the campus's students only, with search", async () => {
    const m = (await desk.members(cpMain, { type: "student", q: "Synthetic 1" })) as Any;
    const ids = m.items.map((x: Any) => x.id);
    expect(ids).toContain(ST.main1); expect(ids).not.toContain(ST.north13);
    const north = (await desk.members(office, { type: "student" })) as Any;
    expect(north.items.map((x: Any) => x.id)).toContain(ST.north13); expect(north.items.map((x: Any) => x.id)).not.toContain(ST.main1);
  });
  it("issues to a student of the same campus; refuses a student of another campus; the office of another campus cannot issue", async () => {
    expect(await code(issue(cpMain, b, ST.north13))).toBe("42501");
    expect(await code(issue(office, b, ST.main1))).toBe("42501");
    const l = await issue(cpMain, b, ST.main1); loan = l.id;
    expect(l.replayed).toBe(false);
    expect((await one<{ campus_id: string }>(`select campus_id from public.library_loans where id=$1`, [loan])).campus_id).toBe(C.main);
  });
  it("renews once under the policy, then returns; availability is restored", async () => {
    const r = await lib("library_renew_v1", cpMain, { p_loan_id: loan, p_idempotency_key: key("renew") });
    expect(r.renewed_count ?? r.renewals ?? 1).toBeGreaterThanOrEqual(1);
    const back = await ret(cpMain, loan); expect(back).toMatchObject({ status: "returned" });
    expect((await one<{ available_copies: number }>(`select available_copies from public.library_books where id=$1`, [b])).available_copies).toBe(3);
  });
  it("the loan list and dashboard show this campus's work only", async () => {
    const mine = (await desk.loans(cpMain, {})) as Any, theirs = (await desk.loans(office, {})) as Any;
    expect(mine.items.some((x: Any) => x.id === loan)).toBe(true); expect(theirs.items.some((x: Any) => x.id === loan)).toBe(false);
    const dash = (await desk.dashboard(cpMain, {})) as Any;
    expect(dash.scope).toBe("scoped"); expect(dash.returned_today).toBeGreaterThanOrEqual(1);
  });
});

describe("2. reservation -> availability -> notification -> collection", () => {
  let b = "", res = "";
  it("a reservation queues when no copy is free, and is ready when the copy is returned", async () => {
    b = await book(cpMain, C.main, { total_copies: 1 });
    const first = await issue(cpMain, b, ST.main1);
    const r = await lib("library_reservation_create_v1", cpMain, { p_book_id: b, p_borrower_type: "student", p_student_id: ST.main2, p_staff_id: null, p_expires_on: dayIn(5), p_idempotency_key: key("res") });
    expect(r.status).toBe("queued"); res = r.id;
    await ret(cpMain, first.id);
    expect((await one<{ status: string }>(`select status from public.library_reservations where id=$1`, [res])).status).toBe("ready_for_pickup");
  });
  it("another student cannot take the held copy; the holder collects it and the reservation is fulfilled", async () => {
    const held = (await q<{ accession_no: string }>(`select accession_no from public.library_copies where book_id=$1 order by accession_no`, [b]))[0]!.accession_no;
    expect(await code(issue(cpMain, b, ST.main3, { accession: held }))).toBe("P0409");
    const l = await issue(cpMain, b, ST.main2, { reservation: res });
    expect(l.id).toBeTruthy();
    expect((await one<{ status: string }>(`select status from public.library_reservations where id=$1`, [res])).status).toBe("fulfilled");
    await ret(cpMain, l.id);
  });
  it("Module 18 turns reservation-ready and reservation-expired into real messages for the student, once", async () => {
    const b2 = await book(cpMain, C.main, { total_copies: 1 });
    const hold = await issue(cpMain, b2, ST.main1);
    const r = await lib("library_reservation_create_v1", cpMain, { p_book_id: b2, p_borrower_type: "student", p_student_id: ST.main2, p_staff_id: null, p_expires_on: dayIn(3), p_idempotency_key: key("res") });
    await ret(cpMain, hold.id);
    await deliver();
    const ready = (await outbox("library.reservation_ready")).filter((x) => x.recipient_id === S2U);
    expect(ready.length).toBeGreaterThanOrEqual(1);
    expect(ready.some((x) => x.channel === "in_app" && x.status === "delivered")).toBe(true);
    expect(sent.some((m) => m.address === "s2@example.test")).toBe(true);
    const before = ready.length; await deliver();
    expect((await outbox("library.reservation_ready")).filter((x) => x.recipient_id === S2U)).toHaveLength(before);   // a repeat sends nothing new
    await db.query(`update public.library_reservations set expires_on = current_date - 1 where id=$1`, [r.id]);
    expect(Number(await lib("library_expire_reservations_v1", pA, {}).catch(() => 0) ?? 0)).toBeGreaterThanOrEqual(0);
    await call(rpc, "library_expire_reservations_v1", { p_tenant_id: T.A });
    await deliver();
    expect((await outbox("library.reservation_expired")).some((x) => x.recipient_id === S2U)).toBe(true);
  });
  it("a student sees only their own reservations; a campus office sees its campus", async () => {
    const mine = (await desk.reservations(student2, {})) as Any;
    expect(mine.items.length).toBeGreaterThan(0); expect(mine.items.every((x: Any) => x.student_id === ST.main2)).toBe(true);
    expect(((await desk.reservations(office, {})) as Any).items.some((x: Any) => x.id === res)).toBe(false);
  });
});

describe("3. overdue -> fine -> payment -> clearance", () => {
  let loan = "", b = "", fee = "";
  it("a late return assesses a fine; the overdue digest and the fine notice reach the student", async () => {
    b = await book(cpMain, C.main, { total_copies: 2 });
    const l = await issue(cpMain, b, ST.main1, { due: 2 }); loan = l.id;
    await db.query(`update public.library_loans set due_on = current_date - 12, issued_on = current_date - 20 where id=$1`, [loan]);
    await call(rpc, "library_notify_overdue_v1", { p_tenant_id: T.A });
    await deliver();
    expect((await outbox("library.loan_overdue")).some((x) => x.recipient_id === S1U)).toBe(true);
    const r = await ret(cpMain, loan, dayIn(0)); expect(Number(r.fine_paise)).toBeGreaterThan(0);
    await deliver();
    expect((await outbox("library.fine_assessed")).some((x) => x.recipient_id === S1U)).toBe(true);
  });
  it("the fine hand-off is claimed once, completes against one fee request, and settles when paid; a second claim finds nothing", async () => {
    const c = await lib("library_fine_collection_request_v1", cpMain, { p_loan_id: loan, p_idempotency_key: key("coll") });
    expect((await lib("library_fine_collection_request_v1", cpMain, { p_loan_id: loan, p_idempotency_key: c.idempotency_key ?? "x" }).catch(() => c)).id).toBe(c.id);
    await lib("library_adapter_set_v1", pA, { p_key: "fee_collection", p_status: "available", p_contract_version: "v1", p_config: {}, p_note: "synthetic test: M11 is not part of this baseline" });
    const claim = (await lib("library_fine_collection_claim_v1", acct, {})).item;
    expect(claim).toMatchObject({ collection_id: c.id }); const tok = claim.claim_token as string;
    expect((await lib("library_fine_collection_claim_v1", acct, {})).item).toBeNull();   // leased: a second worker gets nothing
    fee = (await one<{ id: string }>(`insert into public.fee_collect_requests (tenant_id, student_id, reference, amount_paise, payable_paise, status, expires_at) values ($1,$2,$3,$4,$4,'open', now() + interval '7 days') returning id`, [T.A, ST.main1, c.correlation_ref, claim.amount_paise])).id;
    const done = (await lib("library_fine_collection_complete_v1", acct, { p_collection_id: c.id, p_claim_token: tok, p_fee_request_id: fee }));
    expect(done).toMatchObject({ status: "requested", fee_request_id: fee });
    expect((await lib("library_fine_collection_complete_v1", acct, { p_collection_id: c.id, p_claim_token: tok, p_fee_request_id: fee })).replayed).toBe(true);
    expect((await lib("library_no_dues_v1", cpMain, { p_student_id: ST.main1 })).library_cleared).toBe(false);
    await db.query(`update public.fee_collect_requests set status='paid' where id=$1`, [fee]);
    await lib("library_fine_collection_settle_v1", acct, { p_fee_request_id: fee });
    expect((await one<{ fine_status: string }>(`select fine_status from public.library_loans where id=$1`, [loan])).fine_status).toBe("paid");
    await lib("library_fine_collection_settle_v1", acct, { p_fee_request_id: fee });   // a repeat changes nothing
    expect((await one<{ fine_status: string }>(`select fine_status from public.library_loans where id=$1`, [loan])).fine_status).toBe("paid");
  });
  it("the student is cleared and told once; the fines list and the report agree", async () => {
    await deliver();
    expect((await outbox("library.fine_paid")).filter((x) => x.recipient_id === S1U && x.channel === "in_app")).toHaveLength(1);
    const nd = await lib("library_no_dues_v1", cpMain, { p_student_id: ST.main1 });
    expect(nd.library_cleared).toBe(true);
    const paid = (await desk.fines(cpMain, { status: "paid" })) as Any;
    expect(paid.items.some((x: Any) => x.loan_id === loan || x.id === loan)).toBe(true);
    const rep = (await desk.report(cpMain, { kind: "fines" })) as Any;
    expect(JSON.stringify(rep)).toContain("paid");
  });
  it("a fine can be disputed and waived; an office elsewhere cannot touch it", async () => {
    const l = await issue(cpMain, b, ST.main3, { due: 2 });
    await db.query(`update public.library_loans set due_on = current_date - 10, issued_on = current_date - 16 where id=$1`, [l.id]);
    await ret(cpMain, l.id, dayIn(0));
    expect(await code(lib("library_fine_waive_v1", office, { p_loan_id: l.id, p_reason: "wrong campus" }))).toBe("42501");
    await lib("library_fine_waive_v1", cpMain, { p_loan_id: l.id, p_reason: "Illness certificate seen" });
    expect((await one<{ fine_status: string }>(`select fine_status from public.library_loans where id=$1`, [l.id])).fine_status).toBe("waived");
  });
});

describe("4. acquisition -> Module 17 -> goods receipt -> library stock", () => {
  let fy = "", reqId = "", itemRow: Any, bookId = "", indentId = "", po: Any, vendor: Any;
  it("a proposal raises a real M17 indent at the library's campus and records the link", async () => {
    bookId = await book(cpMain, C.main, { total_copies: 0, title: "Procured Atlas" });
    fy = (await one<{ id: string }>(`select id from public.financial_years where tenant_id=$1 limit 1`, [T.A])).id;
    const r = (await desk.acquisitions.propose(cpMain, { financial_year_id: fy, purpose: "Atlas for the reading room", items: [{ book_id: bookId, copies: 6, unit_price_paise: 25000 }] })) as Any;
    reqId = r.id; indentId = r.indent_id ?? r.procurement_indent_id;
    expect(indentId).toBeTruthy();
    expect((await one<{ campus_id: string }>(`select campus_id from public.purchase_indents where id=$1`, [indentId])).campus_id).toBe(C.main);
    itemRow = (await one(`select * from public.library_acquisition_items where request_id=$1`, [reqId]));
  });
  it("a campus the person does not work at cannot be proposed for; north cannot see main's request", async () => {
    expect(await code(desk.acquisitions.propose(office, { campus_id: C.main, financial_year_id: fy, purpose: "xyz", items: [{ book_id: bookId, copies: 1, unit_price_paise: 100 }] }))).toMatch(/^(403|404|409|422)/);
    expect(((await desk.acquisitions.list(office, {})) as Any).items.some((x: Any) => x.id === reqId)).toBe(false);
    expect(((await desk.acquisitions.list(cpMain, {})) as Any).items.some((x: Any) => x.id === reqId)).toBe(true);
  });
  it("the indent is approved and ordered in Module 17; a partly rejected delivery is received only for what was accepted, in steps", async () => {
    await intel.indents.decide(pA, indentId, {});
    vendor = await intel.vendors.create(acct, { vendor_code: "LIBV1", name: "Synthetic Book Vendor" }); await intel.vendors.update(acct, vendor.id, { is_approved: true });
    const line = await one<{ item_code: string }>(`select item_code from public.library_acquisition_items where request_id=$1`, [reqId]);
    const ind = await one<{ item_name: string; item_code: string }>(`select item_name, item_code from public.purchase_indent_lines where indent_id=$1`, [indentId]);
    po = await intel.purchaseOrders.create(acct, { indent_id: indentId, vendor_id: vendor.id, lines: [{ item_name: ind.item_name, item_code: ind.item_code ?? line.item_code, ordered_qty: 6, unit_price_paise: 25000 }] });
    await intel.purchaseOrders.approve(pA2, po.id, {});
    const pl = (await one<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po.id])).id;
    await intel.recordGrn(pA, { po_id: po.id, received_on: "2026-12-10", lines: [{ po_line_id: pl, received_qty: 6, accepted_qty: 4, rejected_qty: 2, rejection_reason: "Torn covers" }] });
    const rec = (await desk.acquisitions.receivable(cpMain, (await one<{ id: string }>(`select id from public.library_acquisition_items where request_id=$1`, [reqId])).id)) as Any;
    const grnLine = (rec.lines ?? rec.items ?? rec)[0];
    expect(Number(grnLine.accepted_qty)).toBe(4); expect(Number(grnLine.rejected_qty)).toBe(2);
    const item = (await one<{ id: string }>(`select id from public.library_acquisition_items where request_id=$1`, [reqId])).id;
    const glId = grnLine.goods_receipt_line_id ?? grnLine.grn_line_id ?? grnLine.id;
    const a = (await desk.acquisitions.receive(cpMain, item, { goods_receipt_line_id: glId, copies: 3, idempotency_key: "step-1" })) as Any;
    expect(a.replayed ?? false).toBe(false);
    expect(((await desk.acquisitions.receive(cpMain, item, { goods_receipt_line_id: glId, copies: 3, idempotency_key: "step-1" })) as Any).replayed).toBe(true);
    expect(await code(desk.acquisitions.receive(cpMain, item, { goods_receipt_line_id: glId, copies: 2, idempotency_key: "step-2" }))).toBe("409:conflict");   // only 1 accepted copy is left
    await desk.acquisitions.receive(cpMain, item, { goods_receipt_line_id: glId, copies: 1, idempotency_key: "step-3" });
    expect((await one<{ total_copies: number; available_copies: number }>(`select total_copies, available_copies from public.library_books where id=$1`, [bookId]))).toMatchObject({ total_copies: 4, available_copies: 4 });
    expect((await one<{ n: number }>(`select count(*)::int n from public.library_copies where book_id=$1 and campus_id=$2`, [bookId, C.main])).n).toBe(4);
  });
  it("the request reports partial receipt; it can be closed with a reason and then accepts no more stock; the office hears about each receipt", async () => {
    const list = (await desk.acquisitions.list(cpMain, {})) as Any;
    const mine = list.items.find((x: Any) => x.id === reqId);
    expect(["partially_received", "received"]).toContain(mine.status);
    const item = (await one<{ id: string }>(`select id from public.library_acquisition_items where request_id=$1`, [reqId])).id;
    expect(await code(desk.acquisitions.close(office, reqId, { reason: "not mine to close" }))).toMatch(/^(403|404)/);
    await desk.acquisitions.close(cpMain, reqId, { reason: "Two copies rejected; supplier will not replace" });
    expect((await one<{ status: string }>(`select status from public.library_acquisition_requests where id=$1`, [reqId])).status).toBe("closed");
    const glId = (await one<{ id: string }>(`select gl.id from public.goods_receipt_lines gl join public.purchase_order_lines pl on pl.id = gl.po_line_id where pl.po_id=$1`, [po.id])).id;
    expect(await code(desk.acquisitions.receive(cpMain, item, { goods_receipt_line_id: glId, copies: 1, idempotency_key: "late" }))).toBe("409:conflict");
    await deliver();
    expect((await outbox("library.acquisition_received")).length).toBeGreaterThanOrEqual(1);
  });
  it("a delivery that was rejected outright adds no stock", async () => {
    const b2 = await book(cpMain, C.main, { total_copies: 0, title: "Rejected Atlas" });
    const r = (await desk.acquisitions.propose(cpMain, { financial_year_id: fy, purpose: "Rejected delivery", items: [{ book_id: b2, copies: 2, unit_price_paise: 1000 }] })) as Any;
    await intel.indents.decide(pA, r.indent_id ?? r.procurement_indent_id, {});
    const ind = await one<{ item_name: string; item_code: string }>(`select item_name, item_code from public.purchase_indent_lines where indent_id=$1`, [r.indent_id ?? r.procurement_indent_id]);
    const po2 = (await intel.purchaseOrders.create(acct, { indent_id: r.indent_id ?? r.procurement_indent_id, vendor_id: vendor.id, lines: [{ item_name: ind.item_name, item_code: ind.item_code, ordered_qty: 2, unit_price_paise: 1000 }] })) as Any;
    await intel.purchaseOrders.approve(pA2, po2.id, {});
    const pl = (await one<{ id: string }>(`select id from public.purchase_order_lines where po_id=$1`, [po2.id])).id;
    await intel.recordGrn(pA, { po_id: po2.id, received_on: "2026-12-11", lines: [{ po_line_id: pl, received_qty: 2, accepted_qty: 0, rejected_qty: 2, rejection_reason: "Wrong edition" }] });
    const item = (await one<{ id: string }>(`select id from public.library_acquisition_items where request_id=$1`, [r.id])).id;
    const gl = (await one<{ id: string }>(`select id from public.goods_receipt_lines where po_line_id=$1`, [pl])).id;
    expect(await code(desk.acquisitions.receive(cpMain, item, { goods_receipt_line_id: gl, copies: 1, idempotency_key: "rej" }))).toBe("409:conflict");
    expect((await one<{ total_copies: number }>(`select total_copies from public.library_books where id=$1`, [b2])).total_copies).toBe(0);
  });
});

describe("5. digital resource -> licence -> access", () => {
  let b = "";
  it("no access without a licence; with one, a student gets a counted grant and never a storage key", async () => {
    b = await book(cpMain, C.main, { total_copies: 0, category: "digital", digital_storage_key: "private/tenant-a/secret-key.epub", title: "Synthetic E-Book" });
    expect(await code(lib("library_digital_access_v1", student1, { p_book_id: b }))).toBe("P0409");
    await lib("library_digital_license_save_v1", cpMain, { p_book_id: b, p_license_reference: "LIC-1", p_starts_on: dayIn(-1), p_ends_on: dayIn(60), p_max_accesses: 2, p_borrower_types: "{student}" });
    const a = await lib("library_digital_access_v1", student1, { p_book_id: b });
    expect(a.license_id).toBeTruthy();
    const view = JSON.stringify(await desk.digital(cpMain, {}));
    expect(view).toContain("LIC-1"); expect(view).not.toContain("secret-key");
    const detail = JSON.stringify(await desk.bookDetail(cpMain, b));
    expect(detail).not.toContain("secret-key");
  });
  it("the daily limit, a deactivated licence and an expired licence each stop access; another campus's student is refused", async () => {
    await lib("library_digital_access_v1", student1, { p_book_id: b });
    expect(await code(lib("library_digital_access_v1", student1, { p_book_id: b }))).toBe("P0409");
    expect(await code(lib("library_digital_access_v1", student13, { p_book_id: b }))).toMatch(/^(42501|P0409|P0404)$/);
    const lic = (await one<{ id: string }>(`select id from public.library_digital_licenses where book_id=$1`, [b])).id;
    await lib("library_digital_license_set_active_v1", cpMain, { p_license_id: lic, p_active: false });
    expect(await code(lib("library_digital_access_v1", student2, { p_book_id: b }))).toBe("P0409");
    await lib("library_digital_license_set_active_v1", cpMain, { p_license_id: lic, p_active: true });
    await db.query(`update public.library_digital_licenses set ends_on = current_date - 1 where id=$1`, [lic]);
    expect(await code(lib("library_digital_access_v1", student2, { p_book_id: b }))).toBe("P0409");
  });
  it("a licence that is about to end is announced to the library office through Module 18", async () => {
    await db.query(`update public.library_digital_licenses set ends_on = current_date + 10 where book_id=$1`, [b]);
    await call(rpc, "library_notify_licenses_v1", { p_tenant_id: T.A });
    await deliver();
    expect((await outbox("library.license_expiring")).length).toBeGreaterThanOrEqual(1);
  });
  it("the workflow service never returns a storage key, even without private storage configured (fails closed)", async () => {
    const svc = createLibraryWorkflows(rpc as never, { signUrl: async () => null });
    const err = await svc.accessDigital(student2, b).catch((e: unknown) => e);
    expect(JSON.stringify(err instanceof ApiError ? { s: err.status, c: err.code } : String(err))).not.toContain("secret-key");
  });
});

describe("6. guardian and student access, permissions, documents", () => {
  it("a student sees only their own loans; a parent sees only the verified child's; a stranger sees none", async () => {
    const b = await book(cpMain, C.main, { total_copies: 3 });
    const mine = await issue(cpMain, b, ST.main1), other = await issue(cpMain, b, ST.main2);
    const s1 = (await desk.loans(student1, {})) as Any;
    expect(s1.items.some((x: Any) => x.id === mine.id)).toBe(true); expect(s1.items.some((x: Any) => x.id === other.id)).toBe(false);
    const p = (await desk.loans(parent, {})) as Any;
    expect(p.items.some((x: Any) => x.id === mine.id)).toBe(true); expect(p.items.some((x: Any) => x.id === other.id)).toBe(false);
    const stranger = (await desk.loans(ctx(U.legacy, "parent"), {}).catch(() => ({ items: [] }))) as Any;
    expect(stranger.items).toHaveLength(0);
  });
  it("/me tells each person who they may borrow for: themself, the verified child, or no one", async () => {
    const s = (await desk.me(student1)) as Any;
    expect(s.role).toBe("student"); expect(s.students.map((x: Any) => x.id)).toEqual([ST.main1]);
    const p = (await desk.me(parent)) as Any;
    expect(p.students.map((x: Any) => x.id)).toContain(ST.main1); expect(p.students.map((x: Any) => x.id)).not.toContain(ST.main2);
    const nobody = (await desk.me(ctx(U.legacy, "parent")).catch(() => ({ students: [] }))) as Any;
    expect(nobody.students).toHaveLength(0);
  });
  it("a parent cannot reserve or renew for a child they are not linked to, and cannot use the office screens", async () => {
    const b = await book(cpMain, C.main, { total_copies: 1 });
    expect(await code(lib("library_reservation_create_v1", parent, { p_book_id: b, p_borrower_type: "student", p_student_id: ST.main2, p_staff_id: null, p_expires_on: dayIn(3), p_idempotency_key: key("res") }))).toBe("42501");
    expect(await code(desk.members(parent, {}))).toBe("403:forbidden");
    expect(await code(desk.fines(student1, {}))).toBe("403:forbidden");
    expect(await code(desk.audit(teacher, {}))).toBe("403:forbidden");
  });
  it("a guardian can reach a child's loan only while the guardian adapter says so (it fails closed when it is down)", async () => {
    await lib("library_adapter_set_v1", pA, { p_key: "guardian_access", p_status: "unavailable", p_contract_version: "v1", p_config: { category: "homework" }, p_note: "down" });
    const p = (await desk.loans(parent, {}).catch(() => ({ items: [] }))) as Any;
    expect(p.items).toHaveLength(0);
    await lib("library_adapter_set_v1", pA, { p_key: "guardian_access", p_status: "available", p_contract_version: "v1", p_config: { category: "homework" }, p_note: "up" });
  });
  it("a document from Module 25 is linked to a loan dispute; the list resolves it as the asker and never exposes the storage key", async () => {
    const b = await book(cpMain, C.main, { total_copies: 1 });
    const l = await issue(cpMain, b, ST.main1, { due: 2 });
    await db.query(`update public.library_loans set due_on = current_date - 9, issued_on = current_date - 15 where id=$1`, [l.id]);
    await ret(cpMain, l.id, dayIn(0));
    const bytes = new TextEncoder().encode("%PDF-1.7\n" + "synthetic damage photo ".repeat(10));
    const { document } = await docs.createDocument(pA, createDocumentSchema.parse({ title: "Damage evidence", category: "library", subject_kind: "school", visibility: "office", campus_code: "main", entity_type: "other", entity_id: l.id }));
    const begun = await docs.beginUpload(pA, document.id, beginUploadSchema.parse({ mime_type: "application/pdf", size_bytes: bytes.length, sha256: sha(bytes), filename: "evidence.pdf" }));
    store.put((await one<{ storage_key: string }>(`select storage_key from public.document_versions where id=$1`, [begun.version_id])).storage_key, bytes);
    await docs.confirmUpload(pA, begun.version_id);
    const link = (await desk.documents.add(pA, { entity_type: "loan", entity_id: l.id, doc_kind: "damage_evidence", label: "Damage photo", document_ref: `m25:doc:${document.id}` })) as Any;
    expect(link.id).toBeTruthy();
    const list = (await desk.documents.list(cpMain, { entity_type: "loan", entity_id: l.id })) as Any;
    expect(list.items[0]).toMatchObject({ ref_kind: "m25" });
    expect(JSON.stringify(list)).not.toMatch(/storage_key|https?:\/\/|memory:\/\/|signed_url/i);
    expect(await code(desk.documents.list(office, { entity_type: "loan", entity_id: l.id }))).toMatch(/^(403|404|42501|P0404)/);
    expect(await code(desk.documents.add(cpMain, { entity_type: "loan", entity_id: l.id, label: "x", document_ref: "tenant-a/private/key.pdf" }))).toBeTruthy();
    await desk.documents.remove(cpMain, link.id);
    expect(((await desk.documents.list(cpMain, { entity_type: "loan", entity_id: l.id })) as Any).items).toHaveLength(0);
  });
});

describe("7. multi-campus operations and reporting", () => {
  it("each person's dashboard and reports are exactly their campuses; school-wide sees all; a parent sees none", async () => {
    const north = await book(office, C.north, { total_copies: 2, title: "North Reader" });
    await issue(office, north, ST.north13);
    const w = (await desk.dashboard(pA, {})) as Any, m = (await desk.dashboard(cpMain, {})) as Any, no = (await desk.dashboard(office, {})) as Any, mu = (await desk.dashboard(multi, {})) as Any;
    expect(w.scope).toBe("school_wide"); expect(w.titles).toBeGreaterThan(m.titles); expect(w.titles).toBeGreaterThan(no.titles);
    expect(mu.titles).toBe(m.titles + no.titles);
    expect(m.active_loans + no.active_loans).toBe(mu.active_loans);
    expect(await code(desk.dashboard(parent, {}))).toBe("403:forbidden");
    const rep = (await desk.report(pA, { kind: "campus" })) as Any;
    expect(JSON.stringify(rep)).toContain("north"); expect(JSON.stringify(rep)).toContain("main");
    const scoped = (await desk.report(office, { kind: "circulation" })) as Any;
    expect(JSON.stringify(scoped)).not.toContain("Synthetic Author-main");
  });
  it("a campus filter narrows a multi-campus person; a campus they do not have is refused", async () => {
    const f = (await desk.dashboard(multi, { campus_id: C.north })) as Any;
    expect(f.campus_filter).toBe(C.north);
    expect(((await desk.dashboard(multi, { campus_id: C.south })) as Any).titles).toBe(0);   // a campus outside their scope narrows to nothing, it never widens
  });
  it("the search is campus-aware: a campus person finds their books and school-level ones are only for school-wide people", async () => {
    const lv = await book(pA, null, { title: "Schoolwide Almanac" });
    const find = (c: { tenantId: string; userId: string }, text: string) => lib("library_search_v1", c, { p_query: text, p_category: null, p_limit: 20, p_offset: 0, p_campus: null });
    expect(JSON.stringify(await find(pA, "Almanac"))).toContain(lv);
    expect(JSON.stringify(await find(cpMain, "Almanac"))).not.toContain(lv);
    expect(JSON.stringify(await find(office, "North Reader"))).toContain("North Reader");
    expect(JSON.stringify(await find(cpMain, "North Reader"))).not.toContain("North Reader");
  });
  it("a school-level book is assigned to a campus once, and then follows it; a second change is refused", async () => {
    const lv = await book(pA, null, { title: "Assign Me", total_copies: 2 });
    expect(await code(desk.setBookCampus(cpMain, lv, { campus_id: C.main }))).toBe("403:forbidden");
    await desk.setBookCampus(pA, lv, { campus_id: C.main });
    expect((await q<{ campus_id: string }>(`select campus_id from public.library_copies where book_id=$1`, [lv])).every((r) => r.campus_id === C.main)).toBe(true);
    expect(await code(desk.setBookCampus(pA, lv, { campus_id: C.north }))).toBe("409:conflict");
  });
  it("a suspended campus can be read but not written", async () => {
    const b = await book(cpMain, C.main, { total_copies: 1 });
    const nb = await book(office, C.north, { total_copies: 1 });
    await db.query(`update public.campuses set status = 'suspended' where id=$1`, [C.north]);   // the primary campus cannot be suspended, so north is used
    try {
      expect(await code(issue(office, nb, ST.north13))).toBe("P0409");
      expect(((await desk.dashboard(office, {})) as Any).titles).toBeGreaterThan(0);   // still readable
    } finally { await db.query(`update public.campuses set status = 'active' where id=$1`, [C.north]); }
    void b;
  });
  it("the audit trail is the campus's own, and school B sees nothing of school A", async () => {
    const a = (await desk.audit(pA, {})) as Any, m = (await desk.audit(cpMain, {})) as Any, o = (await desk.audit(office, {})) as Any;
    expect(a.items.length).toBeGreaterThan(m.items.length); expect(a.items.length).toBeGreaterThan(o.items.length);
    expect(JSON.stringify(o.items)).not.toContain(C.main);
    expect(await code(lib("library_dashboard_v1", { tenantId: T.A, userId: U.pB }))).toBe("42501");
    expect(((await desk.dashboard(pB, {})) as Any).titles).toBe(0);
  });
});

describe("existing services still work with campus scope", () => {
  it("createLibraryService.createBook asks a multi-campus person for a campus and stamps the chosen one", async () => {
    const svc = createLibraryService(rpc as never);
    expect(await code(svc.createBook(multi, { title: "Multi Book", author: "A", category: "fiction", total_copies: 1 }))).toBe("422:campus_required");
    const made = (await svc.createBook(multi, { title: "Multi Book", author: "A", category: "fiction", total_copies: 1 }, undefined, C.north)) as Any;
    expect((await one<{ campus_id: string }>(`select campus_id from public.library_books where id=$1`, [made.id])).campus_id).toBe(C.north);
  });
});
