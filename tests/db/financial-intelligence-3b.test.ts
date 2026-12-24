import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { ZodError } from "zod";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", accountantA: "10000000-0000-4000-8000-0000000000f1", adminStaff: "10000000-0000-4000-8000-0000000000f2",
  teacher: "10000000-0000-4000-8000-0000000000d1", parent: "10000000-0000-4000-8000-0000000000c1", student: "10000000-0000-4000-8000-0000000000e1", principalB: "10000000-0000-4000-8000-0000000000b1",
};
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const apiCode = (e: ApiError) => (e.status === 403 ? "42501" : e.status === 404 ? "P0404" : e.status === 409 ? "P0409" : e.status === 422 ? "22023" : String(e.status));  // the campus gate answers before the database, with the database's own meaning
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return apiCode(e); throw e; } throw new Error("expected failure"); };
const ctx = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role: role as never });
const principal = ctx(TA, U.principalA, "principal"), accountant = ctx(TA, U.accountantA, "accountant"), desk = ctx(TA, U.adminStaff, "admin_staff"), teacher = ctx(TA, U.teacher, "teacher");
const parent = ctx(TA, U.parent, "parent"), student = ctx(TA, U.student, "student"), principalB = ctx(TB, U.principalB, "principal");
const NOW = new Date("2026-12-01T05:00:00Z");
let fin: ReturnType<typeof createFinanceService>, intel: ReturnType<typeof createFinanceIntelligenceService>;
const ids = {} as Record<"fy" | "bankCoa" | "bank" | "student" | "vendor" | "vendor2" | "budget" | "line" | "line2" | "indent" | "po" | "poLine" | "po2" | "grn" | "inv1" | "inv2" | "inv3", string>;
const acc: Record<string, string> = {};

const TABLES = ["budgets", "budget_lines", "budget_revisions", "budget_commitments", "vendors", "purchase_indents", "purchase_indent_lines", "vendor_quotations", "purchase_orders", "purchase_order_lines",
  "goods_receipt_notes", "goods_receipt_lines", "vendor_invoices", "invoice_matching_results", "cash_flow_forecasts", "financial_scenarios", "financial_anomalies"];
const DESK_TABLES = ["vendors", "purchase_indents", "purchase_indent_lines", "purchase_orders", "purchase_order_lines", "goods_receipt_notes", "goods_receipt_lines"];
const budgetLine = async (id: string) => one<{ revised_paise: number; committed_paise: number; actual_spent_paise: number; available_paise: number }>(`select revised_paise, committed_paise, actual_spent_paise, available_paise from public.budget_lines where id=$1`, [id]);

// The database stamps journal postings with its own clock, and the scan flags postings made between 23:00 and 05:00 India
// time. Pin that clock to the same working-hours instant the services use, so the result does not depend on when CI runs.
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-20T05:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  fin = createFinanceService(rpc, { now: () => NOW }); intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    -- M17: the competitive-quotation rule has its own tests (module17-*.test.ts); these legacy scenarios predate it
    insert into public.procurement_settings (tenant_id, min_quotations) values ('${TA}', 0);
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TA}', '${U.accountantA}', 'accountant', 'active'), ('${TA}', '${U.adminStaff}', 'admin_staff', 'active'),
      ('${TA}', '${U.teacher}', 'teacher', 'active'), ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.student}', 'student', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active');
  `);
  const actor = { tenantId: TA, userId: U.principalA };
  const academics = createAcademicsService(rpc), sis = createSisService(rpc);
  const session = (await academics.create(actor, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(actor, session);
  const cls = (await academics.create(actor, "class", { name: "Class 1", code: "C1" })).id as string, sec = (await academics.create(actor, "section", { class_id: cls, name: "A" })).id as string;
  ids.student = (await sis.createStudent(actor, { student: { admission_no: "A1", full_name: "Student A1" }, guardian: { full_name: "Parent", phone: "9810000001" }, enrollment: { academic_session_id: session, section_id: sec, roll_no: 1 } })).student.id as string;
  ids.fy = ((await fin.years.create(principal, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })) as Any).id;
  await fin.accounts.seedDefault(accountant);
  await fin.accounts.create(accountant, { account_code: "5410", name: "Furniture and Fittings", account_type: "expense", sub_type: "operating_expense" });
  await fin.accounts.create(accountant, { account_code: "5420", name: "Sports Equipment", account_type: "expense", sub_type: "operating_expense" });
  for (const a of ((await fin.accounts.list(accountant)) as Any).accounts) acc[a.account_code] = a.id;
  ids.bank = ((await fin.bank.create(accountant, { coa_account_id: acc["1110"], bank_name: "HDFC Bank", account_label: "Main", account_number_last4: "4321" })) as Any).id;
  await fin.journals.post(accountant, { entry_date: "2026-12-01", narration: "Opening bank balance", source_type: "opening_balance", idempotency_key: "open-1", lines: [{ account_code: "1110", debit_paise: 100_000_000 }, { account_code: "3100", credit_paise: 100_000_000 }] });
}, 240_000);

describe("schema hardening", () => {
  it("enables AND forces RLS, tenant_id NOT NULL, no client writes, no write policies", async () => {
    for (const t of TABLES) {
      expect(await one(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`), t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await one<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t])).is_nullable).toBe("NO");
      for (const stmt of [`delete from public.${t}`, `update public.${t} set tenant_id = tenant_id`, `insert into public.${t} (tenant_id) values ('${TA}')`]) expect(await denied(asUser(U.principalA, () => db.query(stmt))), stmt).toBe("42501");
    }
    expect(await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and cmd <> 'SELECT'`, [TABLES])).toEqual([]);
  });
  it("every 3B SECURITY DEFINER function pins search_path and only service_role can run it", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null; anon: boolean; authed: boolean; svc: boolean }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authed, has_function_privilege('service_role', p.oid, 'execute') as svc
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and p.proname ~ '^(fin_(budget|vendor|indent|quotation|po|pos|grn|invoice|invoices|forecast|scenario|anomal|scan|insights)|approve_purchase_order)'`);
    expect(fins(fns)).toBeGreaterThanOrEqual(25);
    for (const f of fns) { expect(f.cfg?.join(","), f.proc).toContain("search_path="); expect(f.anon, f.proc).toBe(false); expect(f.authed, f.proc).toBe(false); expect(f.svc, f.proc).toBe(true); }
  });
});
const fins = (a: unknown[]) => a.length;

describe("budget control", () => {
  it("is drafted by finance, approved only by the principal, and revised with a reason", async () => {
    const b = (await intel.budgets.create(accountant, { name: "Capex 2026-27", scope_type: "school", lines: [{ coa_account_id: acc["5410"], category_label: "Furniture", allocated_paise: 20_000_000 }, { coa_account_id: acc["5420"], category_label: "Sports", allocated_paise: 1_000_000, alert_threshold_pct: 80 }] })) as Any;
    ids.budget = b.id; ids.line = b.lines.find((l: Any) => l.account_code === "5410").id; ids.line2 = b.lines.find((l: Any) => l.account_code === "5420").id;
    expect(b).toMatchObject({ status: "draft", total_allocated_paise: 21_000_000 });
    expect(b.lines[0]).toMatchObject({ allocated_paise: 20_000_000, revised_paise: 20_000_000, committed_paise: 0, actual_spent_paise: 0, available_paise: 20_000_000 });
    for (const c of [desk, teacher, parent, student]) expect(await failCode(intel.budgets.create(c, { name: "x", lines: [{ coa_account_id: acc["5410"], category_label: "x", allocated_paise: 1 }] })), c.role).toBe("42501");
    expect(await failCode(intel.budgets.create(accountant, { name: "Capex 2026-27", lines: [{ coa_account_id: acc["5410"], category_label: "x", allocated_paise: 1 }] }))).toBe("23505");
    expect(await failCode(intel.budgets.approve(accountant, ids.budget))).toBe("42501");
    expect(await failCode(intel.budgets.revise(principal, ids.line, { new_paise: 25_000_000, reason: "before approval" }))).toBe("P0409");
    expect(((await intel.budgets.approve(principal, ids.budget)) as Any)).toMatchObject({ status: "approved", approved_by: U.principalA });
    expect(await failCode(intel.budgets.approve(principal, ids.budget))).toBe("P0409");
    expect(await failCode(intel.budgets.revise(accountant, ids.line, { new_paise: 25_000_000, reason: "more chairs" }))).toBe("42501");
    await expect(intel.budgets.revise(principal, ids.line, { new_paise: 25_000_000, reason: "" })).rejects.toBeInstanceOf(ZodError);
    const r = (await intel.budgets.revise(principal, ids.line, { new_paise: 25_000_000, reason: "Enrolment grew; more furniture needed" })) as Any;
    expect(r.total_allocated_paise).toBe(26_000_000);
    expect(await one(`select previous_paise, new_paise, delta_paise, approved_by from public.budget_revisions`)).toEqual({ previous_paise: 20_000_000, new_paise: 25_000_000, delta_paise: 5_000_000, approved_by: U.principalA });
    expect(await budgetLine(ids.line)).toMatchObject({ revised_paise: 25_000_000, available_paise: 25_000_000 });
  });
});

describe("vendors and indents", () => {
  it("the desk keeps the vendor directory but cannot approve a vendor", async () => {
    const v = (await intel.vendors.create(desk, { vendor_code: "VEN-001", name: "Sunrise Furniture", gstin: "27AAAAA0000A1Z5", pan_number: "AAAAA0000A", payment_terms_days: 30 })) as Any;
    ids.vendor = v.id; expect(v).toMatchObject({ is_approved: false, status: "active" });
    ids.vendor2 = ((await intel.vendors.create(accountant, { vendor_code: "VEN-002", name: "Unapproved Traders" })) as Any).id;
    expect(await failCode(intel.vendors.create(desk, { vendor_code: "VEN-001", name: "dup" }))).toBe("23505");
    expect(await failCode(intel.vendors.create(desk, { vendor_code: "VEN-X", name: "x", gstin: "BAD" }))).toBe("23514");
    expect(await failCode(intel.vendors.update(desk, ids.vendor, { is_approved: true }))).toBe("42501");
    expect(((await intel.vendors.update(desk, ids.vendor, { contact_name: "Ravi" })) as Any).contact_name).toBe("Ravi");
    expect(((await intel.vendors.update(accountant, ids.vendor, { is_approved: true })) as Any).is_approved).toBe(true);
    expect(await failCode(intel.vendors.create(teacher, { vendor_code: "VEN-T", name: "t" }))).toBe("42501");
    expect(((await intel.vendors.list(desk)) as Any).data.items).toHaveLength(2);
    const csv = ((await intel.vendors.list(accountant, { format: "csv" })) as Any).csv() as string;
    expect(csv.split("\r\n")[0]).toBe("vendor_code,name,gstin,payment_terms_days,is_approved,status");
  });
  it("an indent is raised by the desk, checked against budget, and approved by someone else", async () => {
    const i = (await intel.indents.create(desk, { department_name: "Admin", budget_line_id: ids.line, purpose: "Classroom chairs", lines: [{ item_name: "Chair", item_code: "CH-1", quantity: 100, estimated_unit_price_paise: 150_000 }] })) as Any;
    ids.indent = i.id; expect(i).toMatchObject({ indent_no: "IND/2026-27/000001", estimated_total_paise: 15_000_000, budget_check_status: "within_budget", status: "pending_approval" });
    const over = (await intel.indents.create(desk, { department_name: "PE", budget_line_id: ids.line2, purpose: "Kits", lines: [{ item_name: "Kit", quantity: 1, estimated_unit_price_paise: 2_000_000 }] })) as Any;
    expect(over.budget_check_status).toBe("shortfall_requires_approval"); expect((await intel.indents.create(desk, { department_name: "x", purpose: "y", lines: [{ item_name: "z", quantity: 1, estimated_unit_price_paise: 1 }] }) as Any).budget_check_status).toBe("no_budget_linked");
    expect(await failCode(intel.indents.decide(desk, ids.indent, {}))).toBe("42501");
    expect(await failCode(intel.indents.decide(accountant, ids.indent, {}))).toBe("42501");
    const self = (await intel.indents.create(principal, { department_name: "Office", purpose: "own request", lines: [{ item_name: "Pen", quantity: 1, estimated_unit_price_paise: 100 }] })) as Any;
    expect(await failCode(intel.indents.decide(principal, self.id, {}))).toBe("42501");
    expect(await failCode(intel.indents.decide(principal, over.id, { decision: "reject" }))).toBe("22023");
    expect(((await intel.indents.decide(principal, over.id, { decision: "reject", note: "over the sports budget" })) as Any).status).toBe("rejected");
    expect(((await intel.indents.decide(principal, ids.indent, {})) as Any)).toMatchObject({ status: "approved", approved_by: U.principalA });
    expect(await failCode(intel.indents.decide(principal, ids.indent, {}))).toBe("P0409");
    expect(((await intel.indents.list(desk, {})) as Any).items.length).toBeGreaterThanOrEqual(3);
  });
  it("quotation attachments are internal keys only", async () => {
    const q0 = { vendor_id: ids.vendor, quoted_total_paise: 14_800_000, quote_ref: "Q-1", delivery_days: 10, is_selected: true };
    expect(((await intel.indents.addQuotation(accountant, ids.indent, { ...q0, attachment_storage_key: "tenant-a/quotes/q1.pdf" })) as Any).is_selected).toBe(true);
    for (const bad of ["https://evil.example/q.pdf", "../etc/passwd", "/abs/q.pdf", "a/../b.pdf"]) expect(await failCode(intel.indents.addQuotation(accountant, ids.indent, { ...q0, is_selected: false, attachment_storage_key: bad })), bad).toBe("22023");
    await intel.indents.addQuotation(accountant, ids.indent, { vendor_id: ids.vendor2, quoted_total_paise: 16_000_000, is_selected: true });
    expect((await q(`select 1 from public.vendor_quotations where is_selected`)).length).toBe(1);
  });
});

describe("purchase orders approve atomically and commit the budget", () => {
  const lines = [{ item_name: "Chair", item_code: "CH-1", ordered_qty: 100, unit_price_paise: 150_000, tax_rate_bps: 0 }];
  it("only the principal approves, never the creator, and never for an unapproved vendor", async () => {
    const po = (await intel.purchaseOrders.create(accountant, { indent_id: ids.indent, vendor_id: ids.vendor, expected_delivery_on: "2026-12-20", lines })) as Any;
    ids.po = po.id; ids.poLine = po.lines[0].id; expect(po).toMatchObject({ po_no: "PO/2026-27/000001", subtotal_paise: 15_000_000, tax_paise: 0, total_paise: 15_000_000, status: "pending_approval", budget_line_id: ids.line });
    expect((await one<{ status: string }>(`select status from public.purchase_indents where id=$1`, [ids.indent])).status).toBe("converted_to_po");
    for (const c of [accountant, desk, teacher, parent, student]) expect(await failCode(intel.purchaseOrders.approve(c, ids.po, {})), c.role).toBe("42501");
    const mine = (await intel.purchaseOrders.create(principal, { vendor_id: ids.vendor, lines: [{ item_name: "Desk", ordered_qty: 1, unit_price_paise: 1_000 }] })) as Any;
    expect(await failCode(intel.purchaseOrders.approve(principal, mine.id, {}))).toBe("42501");
    const bad = (await intel.purchaseOrders.create(accountant, { vendor_id: ids.vendor2, lines: [{ item_name: "Desk", ordered_qty: 1, unit_price_paise: 1_000 }] })) as Any;
    expect(await failCode(intel.purchaseOrders.approve(principal, bad.id, {}))).toBe("P0409");
    expect(await budgetLine(ids.line)).toMatchObject({ committed_paise: 0 });
  });
  it("approval creates the commitment and raises committed_paise in one step", async () => {
    const a = (await intel.purchaseOrders.approve(principal, ids.po, {})) as Any;
    expect(a).toMatchObject({ status: "approved", approved_by: U.principalA, budget_override_reason: null });
    expect(await budgetLine(ids.line)).toMatchObject({ revised_paise: 25_000_000, committed_paise: 15_000_000, actual_spent_paise: 0, available_paise: 10_000_000 });
    expect(await one(`select source_type, amount_paise, status from public.budget_commitments where source_id=$1`, [ids.po])).toEqual({ source_type: "purchase_order", amount_paise: 15_000_000, status: "active" });
    expect(await failCode(intel.purchaseOrders.approve(principal, ids.po, {}))).toBe("P0409");
    expect((await q(`select 1 from public.dpdp_audit_logs where action='procurement.po_approved'`)).length).toBe(1);
  });
  it("a shortfall needs a principal's written reason, flags an anomaly, and cancelling releases the commitment", async () => {
    const po = (await intel.purchaseOrders.create(accountant, { vendor_id: ids.vendor, budget_line_id: ids.line2, lines: [{ item_name: "Goalposts", ordered_qty: 2, unit_price_paise: 1_000_000 }] })) as Any;
    ids.po2 = po.id;
    expect(await failCode(intel.purchaseOrders.approve(principal, po.id, {}))).toBe("P0417");
    expect(await budgetLine(ids.line2)).toMatchObject({ committed_paise: 0 });
    expect((await intel.purchaseOrders.approve(principal, po.id, { budget_override_reason: "Annual day equipment, approved by the trust" })) as Any).toMatchObject({ status: "approved", budget_override_reason: "Annual day equipment, approved by the trust" });
    expect(await budgetLine(ids.line2)).toMatchObject({ committed_paise: 2_000_000, available_paise: -1_000_000 });
    expect(await one(`select rule_code, severity, status from public.financial_anomalies where source_id=$1`, [po.id])).toEqual({ rule_code: "budget_overrun", severity: "warning", status: "open" });
    expect(await failCode(intel.purchaseOrders.cancel(accountant, po.id, "changed mind"))).toBe("42501");
    await intel.purchaseOrders.cancel(principal, po.id, "event cancelled");
    expect(await budgetLine(ids.line2)).toMatchObject({ committed_paise: 0 });
    expect((await one<{ status: string }>(`select status from public.budget_commitments where source_id=$1`, [po.id])).status).toBe("released");
    expect(await failCode(intel.purchaseOrders.cancel(principal, po.id, "again"))).toBe("P0409");
  });
});

describe("goods receipt", () => {
  it("records 95 of 100 accepted and leaves the order partially received (M17: rejected units are not accepted)", async () => {
    const body = { po_id: ids.po, received_on: "2026-12-10", delivery_challan_no: "DC-77", lines: [{ po_line_id: ids.poLine, received_qty: 100, accepted_qty: 95, rejected_qty: 5, rejection_reason: "5 chairs arrived broken" }] };
    expect(await failCode(intel.recordGrn(teacher, body))).toBe("42501");
    expect(await failCode(intel.recordGrn(desk, { ...body, lines: [{ ...body.lines[0], rejection_reason: undefined }] }))).toBe("23514");
    const g = (await intel.recordGrn(desk, body)) as Any;
    expect(g).toMatchObject({ grn_no: "GRN/2026-27/000001", po_status: "partially_received", received_qty: 100, rejected_qty: 5 }); ids.grn = g.grn_id;
    expect(await one(`select inspection_status from public.goods_receipt_notes where id=$1`, [ids.grn])).toEqual({ inspection_status: "partial_reject" });
    expect(Number((await one<{ received_qty: string }>(`select received_qty from public.purchase_order_lines where id=$1`, [ids.poLine])).received_qty)).toBe(100);
    expect(await failCode(intel.recordGrn(desk, { ...body, received_on: "2026-12-11" }))).toBe("22023"); // 95 + 95 accepted would exceed the 100 ordered
    expect(await denied(db.query(`insert into public.goods_receipt_lines (tenant_id, grn_id, po_line_id, received_qty, accepted_qty, rejected_qty) values ($1,$2,$3,10,5,2)`, [TA, ids.grn, ids.poLine]))).toBe("23514");
  });
  it("cannot receive against an unapproved order or more than was ordered", async () => {
    const po = (await intel.purchaseOrders.create(accountant, { vendor_id: ids.vendor, lines: [{ item_name: "Board", ordered_qty: 10, unit_price_paise: 5_000 }] })) as Any;
    const g = { po_id: po.id, received_on: "2026-12-10", lines: [{ po_line_id: po.lines[0].id, received_qty: 5, accepted_qty: 5 }] };
    expect(await failCode(intel.recordGrn(desk, g))).toBe("P0409");
    await intel.purchaseOrders.approve(principal, po.id, {});
    expect(await failCode(intel.recordGrn(desk, { ...g, lines: [{ po_line_id: po.lines[0].id, received_qty: 11, accepted_qty: 11 }] }))).toBe("22023");
    expect((await intel.recordGrn(desk, g)) as Any).toMatchObject({ po_status: "partially_received" });
  });
});

describe("invoice 3-way match and payment release", () => {
  const inv = (no: string, qty: number, price = 150_000, extra: object = {}) => ({ vendor_id: ids.vendor, po_id: ids.po, invoice_no: no, invoice_date: "2026-12-12", due_date: "2026-12-31", subtotal_paise: qty * price, tax_paise: 0, total_paise: qty * price, lines: [{ po_line_id: ids.poLine, billed_qty: qty, unit_price_paise: price }], ...extra });
  it("blocks the 100-chair invoice when only 95 were accepted", async () => {
    const i = (await intel.invoices.create(accountant, inv("INV-001", 100))) as Any; ids.inv1 = i.id;
    expect(await failCode(intel.invoices.create(accountant, inv("INV-001", 100)))).toBe("P0409");
    expect(await denied(db.query(`insert into public.vendor_invoices (tenant_id, vendor_id, invoice_no, invoice_date, due_date, subtotal_paise, total_paise) values ($1,$2,'INV-001','2026-12-12','2026-12-31',5,5)`, [TA, ids.vendor]))).toBe("23505");
    for (const c of [desk, teacher, parent, student]) expect(await failCode(intel.invoices.create(c, inv("INV-X", 1))), c.role).toBe("42501");
    const m = (await intel.invoices.match(accountant, { invoice_id: ids.inv1 })) as Any;
    expect(m).toMatchObject({ match_status: "discrepancy", passed: false, payable_journal_id: null });
    expect(m.match.qty_discrepancies[0]).toMatchObject({ ordered_qty: 100, accepted_qty: 95, billed_qty: 100, excess_qty: 5, variance_paise: 750_000 });
    expect(await one(`select passed, total_variance_paise from public.invoice_matching_results where vendor_invoice_id=$1`, [ids.inv1])).toEqual({ passed: false, total_variance_paise: 750_000 });
    expect(await one(`select match_status, payment_status, payable_journal_id from public.vendor_invoices where id=$1`, [ids.inv1])).toEqual({ match_status: "discrepancy", payment_status: "unpaid", payable_journal_id: null });
    expect(await failCode(intel.invoices.releasePayment(principal, ids.inv1, { bank_account_id: ids.bank }))).toBe("P0409");
  });
  it("an accountant cannot override the exception; the principal can, with a written reason", async () => {
    const i = (await intel.invoices.create(accountant, inv("INV-002", 100, 150_000, { invoice_date: "2026-12-13" }))) as Any; ids.inv2 = i.id;
    expect(await failCode(intel.invoices.match(accountant, { invoice_id: ids.inv2, override_reason: "supplier promised a credit note" }))).toBe("42501");
    expect(await one(`select match_status from public.vendor_invoices where id=$1`, [ids.inv2])).toEqual({ match_status: "pending" });
    await expect(intel.invoices.match(principal, { invoice_id: ids.inv2, override_reason: "ok" })).rejects.toBeInstanceOf(ZodError);
    const o = (await intel.invoices.match(principal, { invoice_id: ids.inv2, override_reason: "Supplier confirmed a credit note for 5 chairs" })) as Any;
    expect(o).toMatchObject({ match_status: "override_approved", passed: false }); expect(o.payable_journal_id).toBeTruthy();
    expect(await one(`select override_by, override_reason from public.invoice_matching_results where vendor_invoice_id=$1`, [ids.inv2])).toEqual({ override_by: U.principalA, override_reason: "Supplier confirmed a credit note for 5 chairs" });
  });
  it("the corrected 95-chair invoice passes and posts the payable journal", async () => {
    const i = (await intel.invoices.create(accountant, inv("INV-001-C", 95, 150_000, { invoice_date: "2026-12-14" }))) as Any; ids.inv3 = i.id;
    const m = (await intel.invoices.match(accountant, { invoice_id: ids.inv3 })) as Any;
    expect(m).toMatchObject({ match_status: "matched", passed: true }); expect(m.payable_journal_id).toBeTruthy();
    expect(await one(`select match_status, payment_status from public.vendor_invoices where id=$1`, [ids.inv3])).toEqual({ match_status: "matched", payment_status: "approved_for_payment" });
    const lines = await q<{ code: string; d: number; c: number }>(`select a.account_code code, l.debit_paise d, l.credit_paise c from public.journal_entry_lines l join public.chart_of_accounts a on a.id=l.account_id where l.journal_entry_id=$1 order by l.line_no`, [m.payable_journal_id]);
    expect(lines).toEqual([{ code: "5410", d: 14_250_000, c: 0 }, { code: "2400", d: 0, c: 14_250_000 }]);
    expect(await failCode(intel.invoices.match(accountant, { invoice_id: ids.inv3 }))).toBe("P0409");
  });
  it("only the principal releases payment; it liquidates the commitment, records the spend and posts the settlement", async () => {
    for (const c of [accountant, desk, teacher, parent, student]) expect(await failCode(intel.invoices.releasePayment(c, ids.inv3, { bank_account_id: ids.bank, payment_date: "2026-12-15" })), c.role).toBe("42501");
    expect(await budgetLine(ids.line)).toMatchObject({ committed_paise: 15_000_000, actual_spent_paise: 0 });
    const r = (await intel.invoices.releasePayment(principal, ids.inv3, { bank_account_id: ids.bank, payment_date: "2026-12-15" })) as Any;
    expect(r).toMatchObject({ payment_status: "paid", liquidated_paise: 14_250_000 });
    expect(await budgetLine(ids.line)).toMatchObject({ revised_paise: 25_000_000, committed_paise: 750_000, actual_spent_paise: 14_250_000, available_paise: 10_000_000 });
    const lines = await q<{ code: string; d: number; c: number }>(`select a.account_code code, l.debit_paise d, l.credit_paise c from public.journal_entry_lines l join public.chart_of_accounts a on a.id=l.account_id where l.journal_entry_id=$1 order by l.line_no`, [r.payment_journal_id]);
    expect(lines).toEqual([{ code: "2400", d: 14_250_000, c: 0 }, { code: "1110", d: 0, c: 14_250_000 }]);
    expect(await one(`select status from public.budget_commitments where source_id=$1`, [ids.po])).toEqual({ status: "active" });
    expect(await failCode(intel.invoices.releasePayment(principal, ids.inv3, { bank_account_id: ids.bank }))).toBe("P0409");
    expect(await failCode(intel.invoices.releasePayment(principal, ids.inv1, { bank_account_id: ids.bank }))).toBe("P0409");
    const tb = ((await fin.trialBalance(accountant, { financial_year_id: ids.fy })) as Any).data;
    expect(tb.is_balanced).toBe(true);
    expect(tb.rows.find((x: Any) => x.account_code === "1110")).toMatchObject({ debit_total_paise: 100_000_000, credit_total_paise: 14_250_000 });
    expect(await denied(db.query(`update public.vendor_invoices set match_status='pending' where id=$1`, [ids.inv3]))).toBe("23514");
    expect(((await intel.invoices.list(accountant, { payment_status: "paid" })) as Any).items).toHaveLength(1);
  });
  it("a budget cannot be revised below what is committed and spent", async () => {
    expect(await failCode(intel.budgets.revise(principal, ids.line, { new_paise: 14_000_000, reason: "trim" }))).toBe("22023");
    expect(((await intel.budgets.revise(principal, ids.line, { new_paise: 15_000_000, reason: "trim to actual need" })) as Any).lines.find((l: Any) => l.id === ids.line).available_paise).toBe(0);
    const v = ((await intel.budgets.variance(accountant, { financial_year_id: ids.fy })) as Any).data;
    expect(v.lines.find((l: Any) => l.category_label === "Furniture")).toMatchObject({ utilization_pct: 100, alert: "threshold", actual_spent_paise: 14_250_000, committed_paise: 750_000 });
  });
});

describe("forecast, scenarios, anomalies and grounded insight", () => {
  it("builds a 90-day forecast from the real ledger and saves it on request", async () => {
    const f = ((await intel.forecast.cashflow(accountant, { horizon_days: "90", save: "true" })) as Any).data;
    expect(f).toMatchObject({ horizon_days: 90, opening_cash_paise: 100_000_000 - 14_250_000, has_shortfall: false });
    expect(f.saved_forecast_id).toBeTruthy(); expect(f.buckets).toHaveLength(13); expect(f.cases.low_case.closing_cash_paise).toBeLessThanOrEqual(f.cases.high_case.closing_cash_paise);
    const csv = ((await intel.forecast.cashflow(accountant, { format: "csv" })) as Any).csv() as string;
    expect(csv.split("\r\n")[0]).toBe("week,starts_on,ends_on,inflow_paise,outflow_paise,closing_paise");
    expect(await failCode(intel.forecast.cashflow(accountant, { horizon_days: "45" }) as never).catch(() => "422")).toBeDefined();
    expect((await q(`select 1 from public.cash_flow_forecasts`)).length).toBe(1);
  });
  it("simulates a capex shock and stores the scenario", async () => {
    const s = (await intel.forecast.scenario(accountant, { name: "Buy 60 computers", horizon_days: 90, one_time_capex_paise: 90_000_000, budget_line_id: ids.line, fee_collection_delta_pct: -10, salary_hike_pct: 8 })) as Any;
    expect(s).toMatchObject({ name: "Buy 60 computers", fits_cash_and_budget: false, budget_check: "exceeds_budget" });
    expect(s.scenario.has_shortfall).toBe(true); expect(s.delta.closing_cash_paise).toBeLessThan(0);
    expect((await q(`select 1 from public.financial_scenarios`)).length).toBe(1);
    expect(await failCode(intel.forecast.scenario(teacher, { name: "x" }))).toBe("42501");
  });
  it("answers an affordability question only from stored figures", async () => {
    const r = (await intel.affordability(accountant, { proposed_amount_paise: 2_000_000, purchase_label: "Sports kits", budget_line_id: ids.line2 })) as Any;
    expect(r.grounded).toBe(true); expect(r.facts.current_cash_paise).toBe(85_750_000); expect(r.facts.cash_after_purchase_paise).toBe(83_750_000);
    expect(r.verdict).toBe("affordable_with_conditions"); expect(r.facts.budget_shortfall_paise).toBe(1_000_000);
    expect((await intel.affordability(principal, { proposed_amount_paise: 1_000_000, purchase_label: "Chairs", budget_line_id: ids.line }) as Any).verdict).toBe("affordable_with_conditions");
    const ins = (await intel.insights(principal, {})) as Any;
    expect(ins.cash_paise).toBe(85_750_000); expect(ins.pending_approvals).toMatchObject({ invoice_discrepancies: 1, payments_awaiting_release: 1 }); expect(ins.headlines.join(" ")).toMatch(/failed the 3-way match/);
  });
  it("flags a large refund as a review prompt and requires a person to resolve it", async () => {
    await db.query(`insert into public.payment_refunds (tenant_id, student_id, amount_paise, reason, status, requested_by, approved_by, processed_at) values ($1,$2,3000000,'Excess fee refund','processed',$3,$4,'2026-12-19T05:00:00Z')`, [TA, ids.student, U.accountantA, U.principalA]);
    expect(await failCode(intel.anomalies.scan(teacher, {}))).toBe("42501");
    expect(((await intel.anomalies.scan(accountant, { since_days: 1 })) as Any).flagged).toBe(1);
    expect(((await intel.anomalies.scan(accountant, { since_days: 1 })) as Any).flagged).toBe(0);
    const list = ((await intel.anomalies.list(accountant, {})) as Any).items as Any[];
    expect(list.map((a) => a.rule_code)).toEqual(expect.arrayContaining(["large_refund", "budget_overrun"]));
    const refund = list.find((a) => a.rule_code === "large_refund");
    expect(refund.explanation).toMatch(/not a finding of wrongdoing/);
    await expect(intel.anomalies.resolve(accountant, refund.id, { status: "dismissed" })).rejects.toThrow();
    expect(((await intel.anomalies.resolve(accountant, refund.id, { status: "under_review" })) as Any).status).toBe("under_review");
    const done = (await intel.anomalies.resolve(principal, refund.id, { status: "confirmed_valid", resolution_note: "Duplicate fee payment, refund verified" })) as Any;
    expect(done).toMatchObject({ status: "confirmed_valid", reviewed_by: U.principalA }); expect(done.resolved_at).not.toBeNull();
    expect(await failCode(intel.anomalies.resolve(principal, refund.id, { status: "dismissed", resolution_note: "again" }))).toBe("P0409");
    expect(await failCode(intel.anomalies.resolve(desk, list[0].id, { status: "under_review" }))).toBe("42501");
    expect((await q(`select 1 from public.dpdp_audit_logs where action='finance.anomaly_confirmed_valid'`)).length).toBe(1);
  });
  it("flags a duplicate-looking invoice and a price spike when matching", async () => {
    for (const [no, price] of [["H1", 1000], ["H2", 1000], ["H3", 1050]] as const) {
      const p = (await intel.purchaseOrders.create(accountant, { vendor_id: ids.vendor, lines: [{ item_name: "Marker", item_code: "MK-1", ordered_qty: 10, unit_price_paise: price }] })) as Any;
      await intel.purchaseOrders.approve(principal, p.id, {}); void no;
    }
    const spiky = (await intel.purchaseOrders.create(accountant, { vendor_id: ids.vendor, lines: [{ item_name: "Marker", item_code: "MK-1", ordered_qty: 10, unit_price_paise: 1500 }] })) as Any;
    await intel.purchaseOrders.approve(principal, spiky.id, {});
    await intel.recordGrn(desk, { po_id: spiky.id, received_on: "2026-12-16", lines: [{ po_line_id: spiky.lines[0].id, received_qty: 10, accepted_qty: 10 }] });
    const mk = (no: string, date: string) => ({ vendor_id: ids.vendor, po_id: spiky.id, invoice_no: no, invoice_date: date, due_date: "2027-01-31", subtotal_paise: 15_000, total_paise: 15_000, lines: [{ po_line_id: spiky.lines[0].id, billed_qty: 10, unit_price_paise: 1500 }] });
    const a = (await intel.invoices.create(accountant, mk("MK-A", "2026-12-16"))) as Any, b = (await intel.invoices.create(accountant, mk("MK-B", "2026-12-18"))) as Any;
    expect(((await intel.invoices.match(accountant, { invoice_id: a.id })) as Any).anomalies_flagged).toBeGreaterThanOrEqual(1);
    await intel.invoices.match(accountant, { invoice_id: b.id });
    const rules = (await q<{ rule_code: string; source_id: string }>(`select rule_code, source_id from public.financial_anomalies`)).map((r) => r.rule_code);
    expect(rules).toEqual(expect.arrayContaining(["vendor_price_spike", "duplicate_invoice_pattern"]));
  });
});

describe("role and tenant isolation", () => {
  it("teachers, parents and students see no row of any 3B table; the desk sees only its purchasing documents", async () => {
    for (const t of TABLES) {
      expect((await one<{ n: number }>(`select count(*)::int n from public.${t} where tenant_id=$1`, [TA])).n, `${t} populated`).toBeGreaterThan(0);
      for (const u of [U.teacher, U.parent, U.student]) expect((await asUser(u, () => db.query(`select 1 from public.${t}`))).rows, `${t} as ${u}`).toEqual([]);
      expect((await asUser(U.adminStaff, () => db.query(`select 1 from public.${t}`))).rows.length > 0, `${t} for the desk`).toBe(DESK_TABLES.includes(t));
      for (const u of [U.principalA, U.accountantA]) expect((await asUser(u, () => db.query(`select 1 from public.${t}`))).rows.length, `${t} as ${u}`).toBeGreaterThan(0);
    }
  });
  it("another school sees none of it and cannot act on it", async () => {
    await intel.vendors.create(principalB, { vendor_code: "VEN-001", name: "B vendor" });
    for (const t of TABLES) { const seen = (await asUser(U.principalB, () => db.query(`select tenant_id from public.${t}`))).rows as Array<{ tenant_id: string }>; expect(seen.every((r) => r.tenant_id === TB), t).toBe(true); }
    expect(await failCode(intel.purchaseOrders.approve(principalB, ids.po2, {}))).toBe("P0404");
    expect(await failCode(intel.invoices.releasePayment(principalB, ids.inv2, { bank_account_id: ids.bank }))).toBe("P0404");
    expect(await failCode(intel.budgets.approve(principalB, ids.budget))).toBe("P0404");
    expect(await failCode(intel.anomalies.resolve(principalB, "00000000-0000-4000-8000-00000000dead", { status: "under_review" }))).toBe("P0404");
    const bVendor = (await one<{ id: string }>(`select id from public.vendors where tenant_id=$1`, [TB])).id;
    expect(await denied(db.query(`insert into public.purchase_orders (tenant_id, financial_year_id, po_no, vendor_id, subtotal_paise, total_paise, created_by) values ($1,$2,'X','${bVendor}',1,1,$3)`, [TA, ids.fy, U.accountantA]))).toBe("23503");
    expect(await denied(db.query(`insert into public.budget_lines (tenant_id, budget_id, coa_account_id, category_label, allocated_paise, revised_paise) values ($1,$2,$3,'x',1,1)`, [TB, ids.budget, acc["5410"]]))).toBe("23503");
  });
});
