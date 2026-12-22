import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { isoDate, uuid } from "../common";
import { toCsv } from "../bulk-import/csv";
import { istDate } from "../attendance/service";
import type { TenantContext } from "@/lib/auth/rbac";
import { computeBudgetVarianceReport } from "./budgets-engine";
import { runThreeWayMatch, scoreVendorPerformance } from "./procurement-engine";
import { buildCashFlowForecast, runFinancialScenario, addDays, type ForecastInputs, type Horizon } from "./forecast-engine";
import { detectVendorPriceSpike, detectDuplicateInvoicePattern, detectLargeRefund, detectSettlementVariance, detectUnusualPostingHour, type Anomaly } from "./anomaly-engine";
import { evaluatePurchaseAffordability } from "./decision-engine";
import type { FinResult } from "./service";
import { notify, APPROVER_ROLES, NOTIFY_TEMPLATES as T, type NotifySpec } from "../inventory-procurement/notify";
import { createCampusGate, type CampusKind } from "../inventory-procurement/campus";

type Any = ReturnType<typeof JSON.parse>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;
type FinOut = FinResult & { format: string };

const paise = z.number().int().safe().min(0);
const text = (max: number) => z.string().trim().min(1).max(max);
const key = z.string().trim().min(3).max(500);
const fmt = z.enum(["json", "csv"]).default("json");
const fy = uuid.optional();

export const budgetInput = z.object({
  financial_year_id: fy, name: text(120), scope_type: z.enum(["school", "department", "activity"]).default("school"), department_name: text(120).optional(),
  lines: z.array(z.object({ coa_account_id: uuid, category_label: text(120), allocated_paise: paise, alert_threshold_pct: z.number().int().min(1).max(100).default(85) }).strict()).min(1).max(200),
}).strict();
export const reviseInput = z.object({ new_paise: paise, reason: z.string().trim().min(3).max(300) }).strict();
export const vendorInput = z.object({
  vendor_code: z.string().trim().regex(/^[A-Za-z0-9._-]{1,30}$/), name: text(160), gstin: z.string().trim().toUpperCase().optional(), pan_number: z.string().trim().toUpperCase().optional(), contact_name: text(120).optional(),
  contact_phone: text(30).optional(), contact_email: z.email().optional(), bank_account_last4: z.string().regex(/^\d{4}$/).optional(), bank_ifsc: z.string().trim().toUpperCase().optional(), payment_terms_days: z.number().int().min(0).max(365).default(30),
}).strict();
export const vendorPatch = vendorInput.omit({ vendor_code: true, payment_terms_days: true }).partial().extend({ payment_terms_days: z.number().int().min(0).max(365).optional(), is_approved: z.boolean().optional(), status: z.enum(["active", "suspended", "blacklisted"]).optional() }).strict();
const itemLine = z.object({ item_name: text(160), item_code: text(40).optional(), quantity: z.number().gt(0).max(99_999_999), unit: text(20).default("pcs"), estimated_unit_price_paise: paise, inventory_item_id: uuid.optional() }).strict();
export const indentInput = z.object({ campus_id: uuid.nullable().optional(), financial_year_id: fy, department_name: text(120), budget_line_id: uuid.optional(), purpose: text(500), lines: z.array(itemLine).min(1).max(100) }).strict();
export const indentDecision = z.object({ decision: z.enum(["approve", "reject"]).default("approve"), note: z.string().trim().max(500).optional() }).strict();
export const quotationInput = z.object({
  vendor_id: uuid, quote_ref: text(80).optional(), quoted_total_paise: paise.refine((n) => n > 0), valid_until: isoDate.optional(), delivery_days: z.number().int().min(0).max(365).optional(),
  attachment_storage_key: key.optional(), line_quotes_json: z.array(z.record(z.string(), z.unknown())).max(100).default([]), is_selected: z.boolean().default(false),
}).strict();
export const poInput = z.object({
  campus_id: uuid.nullable().optional(), financial_year_id: fy, indent_id: uuid.optional(), vendor_id: uuid, budget_line_id: uuid.optional(), expected_delivery_on: isoDate.optional(),
  lines: z.array(z.object({ item_name: text(160), item_code: text(40).optional(), ordered_qty: z.number().gt(0).max(99_999_999), unit: text(20).default("pcs"), unit_price_paise: paise, tax_rate_bps: z.number().int().min(0).max(2_800).default(0), inventory_item_id: uuid.optional() }).strict()).min(1).max(100),
}).strict();
export const minQuotationsInput = z.object({ min_quotations: z.number().int().min(0).max(10) }).strict();
export const quotationEvaluateInput = z.object({ price_score: z.number().int().min(1).max(5), quality_score: z.number().int().min(1).max(5), delivery_score: z.number().int().min(1).max(5), remarks: z.string().trim().max(500).optional() }).strict();
export const quotationSelectInput = z.object({ justification: z.string().trim().max(500).optional() }).strict();
export const exceptionRequestInput = z.object({ indent_id: uuid.optional(), vendor_id: uuid.optional(), reason: z.string().trim().min(15).max(500) }).strict().refine((v) => v.indent_id || v.vendor_id, { message: "name the indent or the vendor", path: ["indent_id"] });
export const exceptionDecisionInput = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(500).optional() }).strict();
export const poApprove = z.object({ budget_override_reason: z.string().trim().min(5).max(300).optional() }).strict();
export const grnInput = z.object({
  po_id: uuid, received_on: isoDate, delivery_challan_no: text(60).optional(), notes: text(500).optional(), location_id: uuid.optional(), idempotency_key: z.string().trim().min(3).max(200).optional(),
  lines: z.array(z.object({ po_line_id: uuid, received_qty: z.number().min(0), accepted_qty: z.number().min(0), rejected_qty: z.number().min(0).default(0), rejection_reason: text(300).optional() }).strict()
    .refine((l) => Math.round(l.accepted_qty * 100) + Math.round(l.rejected_qty * 100) === Math.round(l.received_qty * 100), { message: "accepted plus rejected must equal received" })).min(1).max(100),
}).strict();
const invLine = z.object({ po_line_id: uuid, billed_qty: z.number().gt(0), unit_price_paise: paise }).strict();
export const invoiceInput = z.object({
  vendor_id: uuid, po_id: uuid.optional(), invoice_no: text(60), invoice_date: isoDate, due_date: isoDate, subtotal_paise: paise, tax_paise: paise.default(0), total_paise: paise.refine((n) => n > 0),
  lines: z.array(invLine).max(100).default([]), attachment_storage_key: key.optional(),
}).strict().refine((v) => v.subtotal_paise + v.tax_paise === v.total_paise, { message: "subtotal plus tax must equal the total", path: ["total_paise"] }).refine((v) => v.due_date >= v.invoice_date, { message: "due date cannot be before the invoice date", path: ["due_date"] });
export const matchInput = z.object({ invoice_id: uuid, override_reason: z.string().trim().min(5).max(300).optional(), tolerance_bps: z.number().int().min(0).max(1_000).default(0) }).strict();
export const releaseInput = z.object({ bank_account_id: uuid, payment_date: isoDate.optional() }).strict();
export const resolveAnomalyInput = z.object({ status: z.enum(["under_review", "confirmed_valid", "action_taken", "dismissed"]), resolution_note: z.string().trim().max(500).optional() }).strict();
export const scenarioInput = z.object({
  name: text(120), financial_year_id: fy, horizon_days: z.union([z.literal(30), z.literal(60), z.literal(90)]).default(90), budget_line_id: uuid.optional(),
  fee_collection_delta_pct: z.number().min(-100).max(100).optional(), extra_students: z.number().int().min(0).max(5_000).optional(), salary_hike_pct: z.number().min(-50).max(100).optional(),
  one_time_capex_paise: paise.optional(), vendor_payment_delay_days: z.number().int().min(-30).max(90).optional(), avg_monthly_fee_per_student_paise: paise.optional(),
}).strict();
export const affordabilityInput = z.object({ financial_year_id: fy, proposed_amount_paise: paise.refine((n) => n > 0), purchase_label: text(160), budget_line_id: uuid.optional() }).strict();

export function createFinanceIntelligenceService(db: Rpc, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  const today = () => istDate(now());
  const b = (c: Ctx) => ({ p_tenant_id: c.tenantId, p_actor: c.userId });
  // Module 28 campus scope for the procurement records (indents, quotations, orders, receipts, invoices, exceptions).
  const gate = createCampusGate(db);
  /** A list the database pages without knowing the person's campuses: school-wide people get the database's page, others the same list without other campuses' rows. */
  const scopedList = async (c: Ctx, kind: CampusKind, fn: string, f: Record<string, string>, pg: { limit: number; offset: number }): Promise<Any> => {
    if ((await gate.visible(c, kind)) === null) return call<Any>(db, fn, { p_tenant_id: c.tenantId, p_filters: f, p_limit: pg.limit, p_offset: pg.offset });
    const r = await gate.page<Any>(c, kind, async (limit, offset) => (await call<Any>(db, fn, { p_tenant_id: c.tenantId, p_filters: f, p_limit: limit, p_offset: offset })).items ?? [], pg);
    return { items: r.items, total: r.total, truncated: r.truncated };
  };
  /** Best-effort request to Module 18 (Communication) after the business action has succeeded; it can never fail the action. */
  const ping = (c: Ctx, template: (typeof T)[keyof typeof T], dedupeKey: string, to: { roles?: readonly string[]; userIds?: readonly (string | null | undefined)[]; scope?: NotifySpec["scope"] }, variables: Record<string, string | number | null | undefined>) =>
    notify(db, { tenantId: c.tenantId, template, dedupeKey, excludeUserId: c.userId, variables, ...to });

  async function currentFy(c: Ctx, given?: string): Promise<string> {
    if (given) return given;
    const years = await call<Any[]>(db, "fin_years_list", { p_tenant_id: c.tenantId }), t = today();
    const y = years.find((x) => x.starts_on <= t && t <= x.ends_on) ?? years[0];
    if (!y) throw new ApiError(404, "not_found", "no financial year has been set up");
    return y.id as string;
  }
  async function chart(c: Ctx) {
    const r = await call<{ accounts: Any[] }>(db, "fin_accounts_list", { p_tenant_id: c.tenantId });
    return new Map(r.accounts.map((a) => [a.account_code as string, a.id as string]));
  }
  async function forecastInputs(c: Ctx, fyId: string, horizon: Horizon): Promise<{ inputs: ForecastInputs; activeStudents: number }> {
    const asOf = today();
    const d = await call<Any>(db, "fin_forecast_inputs", { p_tenant_id: c.tenantId, p_financial_year_id: fyId, p_as_of: asOf });
    const salaries: Array<{ date: string; amount_paise: number }> = [];
    if (Number(d.monthly_salary_paise) > 0) for (let n = 1; n <= horizon; n++) { const date = addDays(asOf, n); if (date.endsWith("-01")) salaries.push({ date, amount_paise: Number(d.monthly_salary_paise) }); }
    const perStudent = Number(d.active_students) > 0 ? Math.round(d.fee_inflows.reduce((s: number, f: Any) => s + Number(f.amount_paise), 0) / Math.max(Number(d.active_students), 1)) : 0;
    return {
      activeStudents: Number(d.active_students),
      inputs: {
        openingCashPaise: Number(d.opening_cash_paise), horizonDays: horizon, asOf, expectedFeeInflows: d.fee_inflows.map((f: Any) => ({ due_date: f.due_date, amount_paise: Number(f.amount_paise) })), scheduledSalaries: salaries,
        unpaidVendorInvoices: d.vendor_invoices.map((v: Any) => ({ due_date: v.due_date, amount_paise: Number(v.amount_paise) })), approvedPoCommitments: d.po_commitments.map((p: Any) => ({ expected_on: p.expected_on, amount_paise: Number(p.amount_paise) })),
        pendingRefunds: d.pending_refunds.map((r: Any) => ({ amount_paise: Number(r.amount_paise) })), recurringExpenses: [], assumptions: { avg_monthly_fee_per_student_paise: perStudent },
      },
    };
  }
  const forecastCsv = (f: ReturnType<typeof buildCashFlowForecast>) => toCsv(["week", "starts_on", "ends_on", "inflow_paise", "outflow_paise", "closing_paise"], f.buckets.map((x) => [x.week, x.starts_on, x.ends_on, x.inflow_paise, x.outflow_paise, x.closing_paise]));

  return {
    budgets: {
      list: async (c: Ctx, f?: string) => call<Any[]>(db, "fin_budgets_list", { p_tenant_id: c.tenantId, p_financial_year_id: f ?? null }),
      create: async (c: Ctx, raw: unknown) => { const i = budgetInput.parse(raw); return call<Any>(db, "fin_budget_create", { ...b(c), p_data: { ...i, financial_year_id: await currentFy(c, i.financial_year_id) } }); },
      approve: async (c: Ctx, id: string) => call<Any>(db, "fin_budget_approve", { ...b(c), p_id: id }),
      revise: async (c: Ctx, lineId: string, raw: unknown) => { const i = reviseInput.parse(raw); return call<Any>(db, "fin_budget_revise", { ...b(c), p_line_id: lineId, p_new_paise: i.new_paise, p_reason: i.reason }); },
      async variance(c: Ctx, raw: unknown): Promise<FinOut> {
        const q = z.object({ financial_year_id: fy, format: fmt }).parse(raw), lines = await call<Any[]>(db, "fin_budget_variance_data", { p_tenant_id: c.tenantId, p_financial_year_id: q.financial_year_id ?? null });
        const r = computeBudgetVarianceReport(lines.map((l) => ({ ...l, revised_paise: Number(l.revised_paise), committed_paise: Number(l.committed_paise), actual_spent_paise: Number(l.actual_spent_paise), allocated_paise: Number(l.allocated_paise), alert_threshold_pct: Number(l.alert_threshold_pct) })));
        return { format: q.format, data: r, csv: () => toCsv(["budget", "category", "account_code", "revised_paise", "committed_paise", "actual_spent_paise", "available_paise", "utilization_pct", "alert"], r.lines.map((x) => [x.budget_name, x.category_label, x.account_code, x.revised_paise, x.committed_paise, x.actual_spent_paise, x.available_paise, x.utilization_pct, x.alert ?? ""])) };
      },
    },

    vendors: {
      async list(c: Ctx, raw: unknown = {}): Promise<FinOut> {
        const q = z.object({ format: fmt }).parse(raw), rows = await call<Any[]>(db, "fin_vendors_list", { p_tenant_id: c.tenantId });
        return { format: q.format, data: { items: rows }, csv: () => toCsv(["vendor_code", "name", "gstin", "payment_terms_days", "is_approved", "status"], rows.map((v) => [v.vendor_code, v.name, v.gstin ?? "", v.payment_terms_days, v.is_approved, v.status])) };
      },
      create: async (c: Ctx, raw: unknown) => call<Any>(db, "fin_vendor_upsert", { ...b(c), p_data: vendorInput.parse(raw) }),
      update: async (c: Ctx, id: string, raw: unknown) => call<Any>(db, "fin_vendor_upsert", { ...b(c), p_data: { ...vendorPatch.parse(raw), id } }),
      async scorecard(c: Ctx, id: string) {
        const d = await call<Any>(db, "fin_vendor_perf_data", { p_tenant_id: c.tenantId, p_vendor_id: id });
        return scoreVendorPerformance({
          pos: d.pos, grns: d.grns.map((g: Any) => ({ ...g, received_qty: Number(g.received_qty), accepted_qty: Number(g.accepted_qty) })), invoices: d.invoices,
          price_points: d.price_points.map((p: Any) => ({ ...p, unit_price_paise: Number(p.unit_price_paise) })),
        });
      },
    },

    indents: {
      list: async (c: Ctx, f: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => scopedList(c, "indent", "fin_indents_list", f, page),
      create: async (c: Ctx, raw: unknown) => {
        const { campus_id, ...rest } = indentInput.parse(raw), i = rest, campus = await gate.chooseCampus(c, campus_id ?? null);
        const out = await call<Any>(db, "m17_indent_create_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: { ...i, financial_year_id: await currentFy(c, i.financial_year_id) }, p_campus: campus });
        await ping(c, T.indentPending, `indent_pending:${out?.id}`, { roles: APPROVER_ROLES, scope: { kind: "indent", id: out?.id } }, { indent_no: out?.indent_no, department: i.department_name, amount_paise: out?.estimated_total_paise });
        return out;
      },
      decide: async (c: Ctx, id: string, raw: unknown) => {
        await gate.assert(c, "indent", id, true);   // the approver must be allowed at the indent's campus, independently of the person who raised it
        const i = indentDecision.parse(raw ?? {}), out = await call<Any>(db, "fin_indent_decide", { ...b(c), p_id: id, p_decision: i.decision, p_note: i.note ?? null });
        await ping(c, T.indentDecided, `indent_decided:${id}:${i.decision}`, { userIds: [out?.requested_by] }, { indent_no: out?.indent_no, decision: i.decision });
        return out;
      },
      addQuotation: async (c: Ctx, indentId: string, raw: unknown) => gate.assert(c, "indent", indentId, true).then(() => call<Any>(db, "fin_quotation_add", { ...b(c), p_data: { ...quotationInput.parse(raw), indent_id: indentId } })),
      /** Quotations ranked by price with evaluator scores, and whether the school's minimum number of quotations is met. */
      compareQuotations: async (c: Ctx, indentId: string) => gate.assertRead(c, "indent", indentId).then(() => call<Any>(db, "fin_quotation_compare_v1", { p_tenant_id: c.tenantId, p_indent_id: indentId })),
      evaluateQuotation: async (c: Ctx, quotationId: string, raw: unknown) => gate.assert(c, "quotation", quotationId, true).then(() => call<Any>(db, "fin_quotation_evaluate_v1", { ...b(c), p_data: { ...quotationEvaluateInput.parse(raw), quotation_id: quotationId } })),
      selectQuotation: async (c: Ctx, quotationId: string, raw: unknown) => gate.assert(c, "quotation", quotationId, true).then(() => call<Any>(db, "fin_quotation_select_v1", { ...b(c), p_data: { ...quotationSelectInput.parse(raw ?? {}), quotation_id: quotationId } })),
    },

    procurementControls: {
      getSettings: async (c: Ctx) => call<Any>(db, "proc_settings_get_v1", { p_tenant_id: c.tenantId }),
      /** A school-wide rule: refused to anyone limited to some campuses. */
      setMinQuotations: async (c: Ctx, raw: unknown) => gate.assert(c, "school", null, true).then(() => call<Any>(db, "proc_settings_set_v1", { ...b(c), p_data: minQuotationsInput.parse(raw) })),
      requestException: async (c: Ctx, raw: unknown) => {
        const i = exceptionRequestInput.parse(raw);
        if (i.indent_id) await gate.assert(c, "indent", i.indent_id, true);
        const out = await call<Any>(db, "fin_procurement_exception_request_v1", { ...b(c), p_data: i });
        await ping(c, T.exceptionPending, `exception_pending:${out?.id}`, { roles: APPROVER_ROLES, scope: { kind: "exception", id: out?.id } }, { reason: out?.reason });
        return out;
      },
      decideException: async (c: Ctx, id: string, raw: unknown) => { const i = exceptionDecisionInput.parse(raw); await gate.assert(c, "exception", id, true); return call<Any>(db, "fin_procurement_exception_decide_v1", { ...b(c), p_exception_id: id, p_decision: i.decision, p_note: i.note ?? null }); },
      listExceptions: async (c: Ctx, status?: string) => {
        const r = await call<Any>(db, "fin_procurement_exceptions_list_v1", { p_tenant_id: c.tenantId, p_status: status ?? null, p_limit: 100 });
        const rows = Array.isArray(r) ? r : (r.items ?? []), kept = await gate.filter(c, "exception", rows);
        return Array.isArray(r) ? kept : { ...r, items: kept };
      },
    },

    purchaseOrders: {
      list: async (c: Ctx, f: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => scopedList(c, "purchase_order", "fin_pos_list", f, page),
      create: async (c: Ctx, raw: unknown) => {
        const { campus_id, ...i } = poInput.parse(raw);
        // An order made from an indent is for the indent's campus (the database takes it from there and refuses a different one); a stand-alone order is for the chosen campus.
        if (i.indent_id) await gate.assert(c, "indent", i.indent_id, true);
        const campus = i.indent_id && !campus_id ? null : await gate.chooseCampus(c, campus_id ?? null);
        const out = await call<Any>(db, "m17_po_create_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: { ...i, financial_year_id: await currentFy(c, i.financial_year_id) }, p_campus: campus });
        await ping(c, T.poPending, `po_pending:${out?.id}`, { roles: APPROVER_ROLES, scope: { kind: "purchase_order", id: out?.id } }, { po_no: out?.po_no, vendor: out?.vendor_name, amount_paise: out?.total_paise });
        return out;
      },
      approve: async (c: Ctx, id: string, raw: unknown) => {
        await gate.assert(c, "purchase_order", id, true);
        const out = await call<Any>(db, "approve_purchase_order", { p_tenant_id: c.tenantId, p_po_id: id, p_actor_user_id: c.userId, p_budget_override_reason: poApprove.parse(raw ?? {}).budget_override_reason ?? null });
        await ping(c, T.poApproved, `po_approved:${id}`, { userIds: [out?.created_by] }, { po_no: out?.po_no });
        return out;
      },
      cancel: async (c: Ctx, id: string, reason: string) => gate.assert(c, "purchase_order", id, true).then(() => call<Any>(db, "fin_po_cancel", { ...b(c), p_po_id: id, p_reason: reason })),
    },
    recordGrn: async (c: Ctx, raw: unknown) => {
      const i = grnInput.parse(raw);
      // Stock is received into one location: the person must be allowed at the order's campus and at the location's, and the two must agree.
      await call<Any>(db, "m17_receipt_campus_check_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_po_id: i.po_id, p_location_id: i.location_id ?? null });
      const out = await call<Any>(db, "fin_grn_record", { ...b(c), p_data: i });
      const rejected = i.lines.reduce((n, l) => n + l.rejected_qty, 0);
      if (rejected > 0 && !out?.replayed) await ping(c, T.grnRejection, `grn_rejection:${out?.id ?? out?.grn_id}`, { roles: APPROVER_ROLES, scope: { kind: "grn", id: out?.id ?? out?.grn_id } }, { grn_no: out?.grn_no, rejected_qty: rejected });
      return out;
    },

    invoices: {
      list: async (c: Ctx, f: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => scopedList(c, "invoice", "fin_invoices_list", f, page),
      create: async (c: Ctx, raw: unknown) => { const { lines, ...i } = invoiceInput.parse(raw); await (i.po_id ? gate.assert(c, "purchase_order", i.po_id, true) : gate.assert(c, "school", null, true)); return call<Any>(db, "fin_invoice_create", { ...b(c), p_data: { ...i, lines_json: lines } }); },

      /** Runs the 3-way match. Only a clean match, or a principal's written override, posts the payable journal. */
      async match(c: Ctx, raw: unknown) {
        const i = matchInput.parse(raw);
        await gate.assert(c, "invoice", i.invoice_id, true);
        const ctx = await call<Any>(db, "fin_invoice_match_context", { p_tenant_id: c.tenantId, p_invoice_id: i.invoice_id });
        const lines = (ctx.invoice.lines_json as Any[]).map((l) => ({ po_line_id: l.po_line_id, billed_qty: Number(l.billed_qty), unit_price_paise: Number(l.unit_price_paise) }));
        if (lines.length === 0) throw new ApiError(422, "invalid_value", "the invoice has no line items to match");
        const result = runThreeWayMatch({
          poLines: ctx.po_lines.map((l: Any) => ({ ...l, ordered_qty: Number(l.ordered_qty), unit_price_paise: Number(l.unit_price_paise) })),
          grnAcceptedByPoLine: Object.fromEntries(Object.entries(ctx.grn_accepted as Record<string, string>).map(([k, v]) => [k, Number(v)])), invoiceLines: lines, toleranceBps: i.tolerance_bps,
        });
        const ids = await chart(c);
        const expense = ids.get(ctx.expense_account_code ?? "5400"), payable = ids.get("2400");
        let journal: Any | null = null;
        if ((result.passed || i.override_reason) && expense && payable) {
          journal = { entry_date: ctx.invoice.invoice_date, idempotency_key: `vendor_invoice:${i.invoice_id}`, narration: `Vendor invoice ${ctx.invoice.invoice_no} against ${ctx.po.po_no}`,
            lines: [{ account_id: expense, debit_paise: Number(ctx.invoice.total_paise), credit_paise: 0, dimension_json: {} }, { account_id: payable, debit_paise: 0, credit_paise: Number(ctx.invoice.total_paise), dimension_json: {} }] };
        } else if ((result.passed || i.override_reason) && (!expense || !payable)) throw new ApiError(422, "invalid_value", "the chart of accounts has no payables or expense account; seed the default chart first");
        const anomalies: Anomaly[] = [];
        const dup = detectDuplicateInvoicePattern({ id: i.invoice_id, invoice_no: ctx.invoice.invoice_no, invoice_date: ctx.invoice.invoice_date, total_paise: Number(ctx.invoice.total_paise) },
          ctx.recent_vendor_invoices.map((o: Any) => ({ ...o, total_paise: Number(o.total_paise) })));
        if (dup) anomalies.push(dup);
        for (const l of ctx.po_lines as Any[]) {
          const spike = detectVendorPriceSpike({ po_id: ctx.po.id, item_code: l.item_code, item_name: l.item_name, unit_price_paise: Number(l.unit_price_paise), history_paise: (ctx.price_history as Any[]).filter((h) => h.item_code === l.item_code).map((h) => Number(h.unit_price_paise)) });
          if (spike) anomalies.push(spike);
        }
        const out = await call<Any>(db, "fin_invoice_match_commit", {
          ...b(c), p_invoice_id: i.invoice_id, p_result: { passed: result.passed, qty_discrepancies: result.qty_discrepancies, price_discrepancies: result.price_discrepancies, total_variance_paise: result.total_variance_paise, grn_ids: ctx.grn_ids },
          p_override_reason: result.passed ? null : i.override_reason ?? null, p_journal: journal, p_anomalies: anomalies,
        });
        if (!result.passed && !i.override_reason) await ping(c, T.invoiceDiscrepancy, `invoice_discrepancy:${i.invoice_id}`, { roles: APPROVER_ROLES, scope: { kind: "invoice", id: i.invoice_id } }, { invoice_no: ctx.invoice.invoice_no, po_no: ctx.po.po_no, variance_paise: result.total_variance_paise });
        return { ...out, match: result };
      },

      /** Principal only. */
      async releasePayment(c: Ctx, id: string, raw: unknown) {
        const i = releaseInput.parse(raw);
        await gate.assert(c, "invoice", id, true);   // paying an invoice is a write on the campus the invoice belongs to
        const ids = await chart(c);
        const banks = await call<Any[]>(db, "fin_bank_accounts_list", { p_tenant_id: c.tenantId }), bank = banks.find((x) => x.id === i.bank_account_id);
        if (!bank) throw new ApiError(404, "not_found", "bank account not found");
        const inv = await call<Any>(db, "fin_invoices_list", { p_tenant_id: c.tenantId, p_filters: {}, p_limit: 200, p_offset: 0 }).then((r) => (r.items as Any[]).find((x) => x.id === id));
        if (!inv) throw new ApiError(404, "not_found");
        const payable = ids.get("2400");
        if (!payable) throw new ApiError(422, "invalid_value", "the chart of accounts has no payables account");
        const amt = Number(inv.total_paise);
        return call<Any>(db, "fin_invoice_release_payment", { ...b(c), p_invoice_id: id, p_data: { bank_account_id: i.bank_account_id, journal: {
          entry_date: i.payment_date ?? today(), idempotency_key: `vendor_payment:${id}`, narration: `Payment of vendor invoice ${inv.invoice_no}`,
          lines: [{ account_id: payable, debit_paise: amt, credit_paise: 0, dimension_json: {} }, { account_id: bank.coa_account_id, debit_paise: 0, credit_paise: amt, dimension_json: {} }] } } });
      },
    },

    forecast: {
      async cashflow(c: Ctx, raw: unknown): Promise<FinOut> {
        const q = z.object({ horizon_days: z.coerce.number().pipe(z.union([z.literal(30), z.literal(60), z.literal(90)])).default(90), financial_year_id: fy, save: z.enum(["true", "false"]).default("false"), format: fmt }).parse(raw);
        const fyId = await currentFy(c, q.financial_year_id), { inputs } = await forecastInputs(c, fyId, q.horizon_days as Horizon), f = buildCashFlowForecast(inputs);
        let saved: Any = null;
        if (q.save === "true") saved = await call<Any>(db, "fin_forecast_save", { ...b(c), p_data: { financial_year_id: fyId, horizon_days: f.horizon_days, opening_cash_paise: f.opening_cash_paise, total_expected_inflow_paise: f.total_expected_inflow_paise, total_expected_outflow_paise: f.total_expected_outflow_paise,
          closing_cash_paise: f.closing_cash_paise, lowest_projected_cash_paise: f.lowest_projected_cash_paise, lowest_cash_date: f.lowest_cash_date, has_shortfall: f.has_shortfall, assumptions_json: { ...f.assumptions, cases: f.cases, disclaimer: f.disclaimer }, buckets_json: f.buckets } });
        return { format: q.format, data: { ...f, saved_forecast_id: saved?.id ?? null }, csv: () => forecastCsv(f) };
      },
      async scenario(c: Ctx, raw: unknown) {
        const i = scenarioInput.parse(raw), fyId = await currentFy(c, i.financial_year_id), { inputs } = await forecastInputs(c, fyId, i.horizon_days);
        let budgetAvailable: number | undefined;
        if (i.budget_line_id) { const l = await call<Any>(db, "fin_budget_line_get", { p_tenant_id: c.tenantId, p_id: i.budget_line_id }); if (!l) throw new ApiError(404, "not_found", "budget line not found"); budgetAvailable = Number(l.available_paise); }
        const { name, financial_year_id: _f, horizon_days: _h, budget_line_id: _b, ...s } = i; void _f; void _h; void _b;
        const result = runFinancialScenario(inputs, { ...s, budget_available_paise: budgetAvailable });
        const saved = await call<Any>(db, "fin_scenario_save", { ...b(c), p_data: { name, assumptions_json: { ...s, horizon_days: i.horizon_days }, result_json: result } });
        return { scenario_id: saved.id, name, ...result };
      },
    },

    anomalies: {
      list: async (c: Ctx, f: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => call<Any>(db, "fin_anomalies_list", { p_tenant_id: c.tenantId, p_filters: f, p_limit: page.limit, p_offset: page.offset }),
      resolve: async (c: Ctx, id: string, raw: unknown) => { const i = resolveAnomalyInput.parse(raw); return call<Any>(db, "fin_anomaly_resolve", { ...b(c), p_id: id, p_status: i.status, p_note: i.resolution_note ?? null }); },
      /** Looks at recent refunds, accepted settlement variances and out-of-hours postings. Safe to run repeatedly. */
      async scan(c: Ctx, raw: unknown = {}) {
        const q = z.object({ since_days: z.number().int().min(1).max(90).default(30) }).strict().parse(raw ?? {});
        const d = await call<Any>(db, "fin_scan_data", { p_tenant_id: c.tenantId, p_since: addDays(today(), -q.since_days) });
        const found = [
          ...d.refunds.map((r: Any) => detectLargeRefund({ id: r.id, amount_paise: Number(r.amount_paise) })),
          ...d.settlements.map((m: Any) => detectSettlementVariance({ id: m.id, variance_paise: Number(m.variance_paise), gross_paise: Number(m.gross_paise) })),
          ...d.entries.map((e: Any) => detectUnusualPostingHour(e)),
        ].filter((x): x is Anomaly => x !== null);
        return call<Any>(db, "fin_anomalies_record", { ...b(c), p_items: found });
      },
    },

    async insights(c: Ctx, raw: unknown) {
      const q = z.object({ financial_year_id: fy }).parse(raw), fyId = await currentFy(c, q.financial_year_id), asOf = today();
      const d = await call<Any>(db, "fin_insights_data", { p_tenant_id: c.tenantId, p_financial_year_id: fyId, p_as_of: asOf });
      const forecast = buildCashFlowForecast((await forecastInputs(c, fyId, 90)).inputs);
      const variance = computeBudgetVarianceReport((d.budget_lines as Any[]).map((l) => ({ ...l, revised_paise: Number(l.revised_paise), committed_paise: Number(l.committed_paise), actual_spent_paise: Number(l.actual_spent_paise), alert_threshold_pct: Number(l.alert_threshold_pct) })));
      const headlines: string[] = [];
      if (forecast.has_shortfall) headlines.push(`Cash is projected to go negative on ${forecast.lowest_cash_date} in the base case.`);
      if (forecast.cases.low_case.has_shortfall && !forecast.has_shortfall) headlines.push("A shortfall appears only if collections come in at the low case.");
      for (const a of variance.alerts) headlines.push(`${a.category_label} budget is ${a.alert === "overrun" ? "overspent" : "near its limit"} (${a.utilization_pct}% used).`);
      if (d.pending.purchase_orders > 0) headlines.push(`${d.pending.purchase_orders} purchase order(s) await principal approval.`);
      if (d.pending.invoice_discrepancies > 0) headlines.push(`${d.pending.invoice_discrepancies} vendor invoice(s) failed the 3-way match.`);
      if (d.pending.payments_awaiting_release > 0) headlines.push(`${d.pending.payments_awaiting_release} vendor payment(s) are ready for release.`);
      return { as_of: asOf, cash_paise: Number(d.cash_paise), forecast: { lowest_projected_cash_paise: forecast.lowest_projected_cash_paise, lowest_cash_date: forecast.lowest_cash_date, has_shortfall: forecast.has_shortfall, closing_cash_paise: forecast.closing_cash_paise, cases: forecast.cases },
        budget: variance.totals, budget_alerts: variance.alerts, open_anomalies: d.open_anomalies, pending_approvals: d.pending, headlines };
    },

    async affordability(c: Ctx, raw: unknown) {
      const i = affordabilityInput.parse(raw), fyId = await currentFy(c, i.financial_year_id), asOf = today();
      const d = await call<Any>(db, "fin_insights_data", { p_tenant_id: c.tenantId, p_financial_year_id: fyId, p_as_of: asOf });
      const f = buildCashFlowForecast((await forecastInputs(c, fyId, 90)).inputs);
      let line: Any | null = null;
      if (i.budget_line_id) { line = await call<Any>(db, "fin_budget_line_get", { p_tenant_id: c.tenantId, p_id: i.budget_line_id }); if (!line) throw new ApiError(404, "not_found", "budget line not found"); }
      return evaluatePurchaseAffordability({
        currentCashPaise: Number(d.cash_paise), forecast: { lowest_projected_cash_paise: f.lowest_projected_cash_paise, lowest_cash_date: f.lowest_cash_date, has_shortfall: f.has_shortfall, horizon_days: f.horizon_days },
        budgetLine: line ? { revised_paise: Number(line.revised_paise), committed_paise: Number(line.committed_paise), actual_spent_paise: Number(line.actual_spent_paise) } : null, proposedAmountPaise: i.proposed_amount_paise, purchaseLabel: i.purchase_label,
      });
    },
  };
}
