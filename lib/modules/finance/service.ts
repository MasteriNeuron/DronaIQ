import { rowsInCampus } from "../campus-scope";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { isoDate, uuid } from "../common";
import { parseCsv, toCsv, headerKey } from "../bulk-import/csv";
import { istDate } from "../attendance/service";
import type { TenantContext } from "@/lib/auth/rbac";
import { rupeesToPaise, MoneyError } from "./money";
import { buildDefaultIndianSchoolCOA } from "./coa-seed";
import { computeTrialBalance, computeIncomeAndExpenditure, computeBalanceSheet, computeCashFlowSummary, type LedgerAccount, type LedgerLine } from "./statements";
import { computeRevenueAnalytics, buildAccountRecords, classifyCollectionAccounts, type InvoiceRow } from "./revenue";
import { matchStatementLines, DEFAULT_FEE_POLICY } from "./reconciliation";
import { processFinanceEvent, type FinanceEvent, type RuleVersion, type JournalDraft } from "./event-processor";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;
export interface FinResult { data: Row; csv: () => string }

const paise = z.number().int().safe().min(0);
const text = (max: number) => z.string().trim().min(1).max(max);

export const yearInput = z.object({ name: text(60), starts_on: isoDate, ends_on: isoDate, legal_entity_type: z.enum(["trust", "society", "section8", "private", "other"]).default("trust") }).strict()
  .refine((v) => v.ends_on > v.starts_on, { message: "ends_on must be after starts_on", path: ["ends_on"] });
export const periodActionInput = z.object({ action: z.enum(["lock", "close", "reopen"]) }).strict();
export const accountInput = z.object({
  parent_account_id: uuid.optional(), account_code: z.string().trim().regex(/^[A-Za-z0-9._-]{1,20}$/), name: text(120),
  account_type: z.enum(["asset", "liability", "equity", "income", "expense"]),
  sub_type: z.enum(["bank", "upi_clearing", "receivable", "inventory", "payable", "statutory", "unearned_revenue", "deposit", "corpus", "fee_income", "operating_expense", "gateway_fee", "other"]).default("other"),
  gst_treatment: z.enum(["exempt_education", "taxable", "non_gst", "not_applicable"]).default("not_applicable"),
}).strict();
export const accountPatch = z.object({ id: uuid, name: text(120).optional(), is_active: z.boolean().optional(), gst_treatment: accountInput.shape.gst_treatment.optional(), sub_type: accountInput.shape.sub_type.optional(), parent_account_id: uuid.nullable().optional() }).strict();

const lineInput = z.object({ account_id: uuid.optional(), account_code: z.string().trim().max(20).optional(), debit_paise: paise.default(0), credit_paise: paise.default(0), dimension_json: z.record(z.string(), z.string().max(100)).default({}), line_memo: text(200).optional() }).strict()
  .refine((l) => (l.account_id ? 1 : 0) + (l.account_code ? 1 : 0) === 1, { message: "give account_id or account_code" })
  .refine((l) => (l.debit_paise > 0) !== (l.credit_paise > 0), { message: "a line is either a debit or a credit, never both or neither" });
export const journalInput = z.object({
  entry_date: isoDate, narration: text(500), source_type: z.enum(["manual", "opening_balance"]).default("manual"), idempotency_key: text(120).optional(), lines: z.array(lineInput).min(2).max(100),
}).strict().refine((v) => v.lines.reduce((s, l) => s + l.debit_paise, 0) === v.lines.reduce((s, l) => s + l.credit_paise, 0), { message: "debits must equal credits", path: ["lines"] });
export const reverseInput = z.object({ reversal_date: isoDate, reason: z.string().trim().min(3).max(300) }).strict();

export const bankAccountInput = z.object({ coa_account_id: uuid, bank_name: text(100), account_label: text(100), account_number_last4: z.string().regex(/^\d{4}$/), ifsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).optional() }).strict();
const stmtLine = z.object({ txn_date: isoDate, value_date: isoDate.optional(), reference_no: z.string().trim().max(100).optional(), description: text(300), credit_paise: paise.default(0), debit_paise: paise.default(0), running_balance_paise: z.number().int().safe().optional() }).strict()
  .refine((l) => (l.credit_paise > 0) !== (l.debit_paise > 0), { message: "a line is either a credit or a debit" });
export const importInput = z.discriminatedUnion("format", [
  z.object({ format: z.literal("csv"), bank_account_id: uuid, filename: text(200), content: z.string().min(1).max(2_000_000) }).strict(),
  z.object({ format: z.literal("json"), bank_account_id: uuid, filename: text(200), lines: z.array(stmtLine).min(1).max(5000) }).strict(),
]);
export const matchInput = z.object({ bank_account_id: uuid, fee_bps: z.number().int().min(0).max(1000).optional(), gst_bps_on_fee: z.number().int().min(0).max(2800).optional() }).strict();
export const resolveInput = z.object({
  bank_account_id: uuid, action: z.enum(["match", "exception", "ignore"]), gateway_order_id: uuid.optional(), gateway_fee_paise: paise.default(0), tax_paise: paise.default(0),
  resolution_note: z.string().trim().min(3).max(500), entry_date: isoDate.optional(), post_journal: z.boolean().default(true),
}).strict().refine((v) => v.action !== "match" || !!v.gateway_order_id, { message: "gateway_order_id is required to match", path: ["gateway_order_id"] });

const asOfQuery = z.object({ financial_year_id: uuid, as_of: isoDate.optional(), format: z.enum(["json", "csv"]).default("json") });
const stmtQuery = asOfQuery.extend({ type: z.enum(["balance_sheet", "income_expenditure", "cash_flow"]) });

/** Parses a bank's CSV export. Column names are matched loosely; amounts are read as decimal strings, never as floats. */
export function parseStatementCsv(content: string) {
  const rows = parseCsv(content);
  if (rows.length < 2) throw new ApiError(400, "invalid_csv", "the statement has no lines");
  const headers = rows[0]!.map(headerKey);
  const col = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const iDate = col("txn_date", "date", "transaction_date", "tran_date"), iDesc = col("description", "narration", "particulars", "remarks"), iRef = col("reference_no", "reference", "ref_no", "chq_ref_no", "utr");
  const iDeb = col("debit", "withdrawal", "withdrawals", "debit_amount", "dr"), iCred = col("credit", "deposit", "deposits", "credit_amount", "cr"), iBal = col("balance", "running_balance", "closing_balance"), iVal = col("value_date", "value_dt");
  if (iDate < 0 || iDesc < 0 || (iDeb < 0 && iCred < 0)) throw new ApiError(400, "invalid_csv", "the statement needs date, description and debit/credit columns");
  const date = (s: string, line: number) => {
    const t = s.trim(); let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t), iso = "";
    if (m) iso = t;
    else { m = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(t); if (m) iso = `${m[3]}-${m[2]}-${m[1]}`; }
    try { if (iso && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso) return iso; } catch { /* falls through to the error below */ }
    throw new ApiError(400, "invalid_csv", `line ${line}: unreadable date "${s}"`);
  };
  const amount = (s: string | undefined, line: number) => { if (!s || !s.trim() || s.trim() === "-") return 0; try { return rupeesToPaise(s); } catch (e) { if (e instanceof MoneyError) throw new ApiError(400, "invalid_csv", `line ${line}: ${e.message}`); throw e; } };
  return rows.slice(1).map((r, i) => {
    const line = i + 2, credit = iCred >= 0 ? amount(r[iCred], line) : 0, debit = iDeb >= 0 ? amount(r[iDeb], line) : 0;
    return {
      txn_date: date(r[iDate] ?? "", line), value_date: iVal >= 0 && r[iVal]?.trim() ? date(r[iVal]!, line) : undefined, reference_no: iRef >= 0 ? r[iRef]?.trim() || undefined : undefined,
      description: (r[iDesc] ?? "").trim() || "(no description)", credit_paise: credit, debit_paise: debit, running_balance_paise: iBal >= 0 && r[iBal]?.trim() ? amount(r[iBal], line) : undefined,
    };
  });
}

export function createFinanceService(db: Rpc, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  const today = () => istDate(now());
  const b = (c: Ctx) => ({ p_tenant_id: c.tenantId, p_actor: c.userId });

  async function chart(c: Ctx) {
    const r = await call<{ accounts: Array<LedgerAccount & Row>; rules: Array<RuleVersion & Row> }>(db, "fin_accounts_list", { p_tenant_id: c.tenantId });
    return { accounts: r.accounts, rules: r.rules, byCode: new Map(r.accounts.map((a) => [a.account_code, a.id])) };
  }
  async function postDraft(c: Ctx, j: JournalDraft) {
    return call<{ entry_id: string; entry_no: string; replayed: boolean }>(db, "post_journal_entry", {
      p_tenant_id: c.tenantId, p_entry_date: j.entry_date, p_source_type: j.source_type, p_source_id: j.source_id, p_idempotency_key: j.idempotency_key, p_narration: j.narration,
      p_lines: j.lines, p_actor_user_id: c.userId || null, p_rule_version_id: j.rule_version_id,
    });
  }

  async function statementData(c: Ctx, q: z.infer<typeof asOfQuery>) {
    const d = await call<{ financial_year: Row; as_of: string; accounts: LedgerAccount[]; lines: LedgerLine[] }>(db, "fin_statement_lines", { p_tenant_id: c.tenantId, p_financial_year_id: q.financial_year_id, p_as_of: q.as_of ?? null });
    return d;
  }

  return {
    years: {
      list: async (c: Ctx) => call<Row[]>(db, "fin_years_list", { p_tenant_id: c.tenantId }),
      create: async (c: Ctx, raw: unknown) => call<Row>(db, "fin_year_create", { ...b(c), p_data: yearInput.parse(raw) }),
    },
    setPeriodStatus: async (c: Ctx, id: string, raw: unknown) => call<Row>(db, "fin_period_set_status", { ...b(c), p_period_id: id, p_action: periodActionInput.parse(raw).action }),

    accounts: {
      list: async (c: Ctx) => { const r = await call<Row>(db, "fin_accounts_list", { p_tenant_id: c.tenantId }); return r; },
      create: async (c: Ctx, raw: unknown) => {
        const i = accountInput.parse(raw);
        return call<Row>(db, "fin_coa_upsert", { ...b(c), p_data: { ...i, normal_balance: i.account_type === "asset" || i.account_type === "expense" ? "debit" : "credit" } });
      },
      update: async (c: Ctx, raw: unknown) => call<Row>(db, "fin_coa_upsert", { ...b(c), p_data: accountPatch.parse(raw) }),
      seedDefault: async (c: Ctx) => { const s = buildDefaultIndianSchoolCOA(); return call<Row>(db, "fin_coa_seed", { ...b(c), p_accounts: s.accounts, p_rules: s.rules }); },
    },

    journals: {
      list: async (c: Ctx, f: Record<string, string> = {}, page = { limit: 50, offset: 0 }) => call<Row>(db, "fin_journals_list", { p_tenant_id: c.tenantId, p_filters: f, p_limit: page.limit, p_offset: page.offset }),
      post: async (c: Ctx, raw: unknown) => {
        const i = journalInput.parse(raw);
        const { byCode } = await chart(c);
        const lines = i.lines.map((l) => {
          const id = l.account_id ?? byCode.get(l.account_code!);
          if (!id) throw new ApiError(422, "invalid_value", `unknown account ${l.account_code}`);
          return { account_id: id, debit_paise: l.debit_paise, credit_paise: l.credit_paise, dimension_json: l.dimension_json, line_memo: l.line_memo };
        });
        return call<Row>(db, "post_journal_entry", { p_tenant_id: c.tenantId, p_entry_date: i.entry_date, p_source_type: i.source_type, p_source_id: null, p_idempotency_key: i.idempotency_key ?? `manual:${randomUUID()}`, p_narration: i.narration, p_lines: lines, p_actor_user_id: c.userId, p_rule_version_id: null });
      },
      reverse: async (c: Ctx, id: string, raw: unknown) => {
        const i = reverseInput.parse(raw);
        return call<Row>(db, "reverse_journal_entry", { p_tenant_id: c.tenantId, p_original_entry_id: id, p_reversal_date: i.reversal_date, p_reason: i.reason, p_actor_user_id: c.userId });
      },
    },

    ledger: async (c: Ctx, f: Record<string, string>, page = { limit: 100, offset: 0 }, format = "json"): Promise<FinResult & { format: string }> => {
      const r = await call<{ total: number; items: Row[] }>(db, "fin_ledger", { p_tenant_id: c.tenantId, p_filters: f, p_limit: page.limit, p_offset: page.offset });
      return { format, data: r, csv: () => toCsv(["entry_no", "entry_date", "source_type", "account_code", "account_name", "debit_paise", "credit_paise", "narration", "line_memo"], r.items.map((x) => [x.entry_no, x.entry_date, x.source_type, x.account_code, x.account_name, x.debit_paise, x.credit_paise, x.narration, x.line_memo ?? ""])) };
    },

    async trialBalance(c: Ctx, raw: unknown): Promise<FinResult & { format: string }> {
      const q = asOfQuery.parse(raw), d = await statementData(c, q), tb = computeTrialBalance(d.accounts, d.lines);
      return { format: q.format, data: { financial_year: d.financial_year, as_of: d.as_of, ...tb }, csv: () => toCsv(["account_code", "name", "debit_total_paise", "credit_total_paise", "closing_debit_paise", "closing_credit_paise"], tb.rows.map((r) => [r.account_code, r.name, r.debit_total_paise, r.credit_total_paise, r.closing_debit_paise, r.closing_credit_paise])) };
    },

    async statement(c: Ctx, raw: unknown): Promise<FinResult & { format: string }> {
      const q = stmtQuery.parse(raw), d = await statementData(c, q);
      const head = { type: q.type, financial_year: d.financial_year, as_of: d.as_of };
      if (q.type === "balance_sheet") {
        const s = computeBalanceSheet(d.accounts, d.lines);
        return { format: q.format, data: { ...head, ...s }, csv: () => toCsv(["section", "account_code", "name", "amount_paise"], [
          ...(["assets", "liabilities", "equity"] as const).flatMap((k) => s[k].rows.map((r) => [k, r.account_code, r.name, r.amount_paise])),
          ["equity", "", "Current period surplus", s.current_period_surplus_paise], ["total", "", "Total assets", s.total_assets_paise], ["total", "", "Total liabilities and equity", s.total_liabilities_and_equity_paise]]) };
      }
      if (q.type === "income_expenditure") {
        const s = computeIncomeAndExpenditure(d.accounts, d.lines);
        return { format: q.format, data: { ...head, ...s }, csv: () => toCsv(["section", "account_code", "name", "amount_paise"], [
          ...s.income.rows.map((r) => ["income", r.account_code, r.name, r.amount_paise]), ...s.expenditure.rows.map((r) => ["expenditure", r.account_code, r.name, r.amount_paise]),
          ["total", "", "Net surplus or deficit", s.net_surplus_or_deficit_paise]]) };
      }
      const s = computeCashFlowSummary(d.accounts, d.lines);
      return { format: q.format, data: { ...head, ...s }, csv: () => toCsv(["activity", "inflow_paise", "outflow_paise", "net_paise"], (["operating", "investing", "financing"] as const).map((k) => [k, s[k].inflow_paise, s[k].outflow_paise, s[k].net_paise])) };
    },

    async receivables(c: Ctx, raw: unknown): Promise<FinResult & { format: string }> {
      const q = z.object({ as_of: isoDate.optional(), format: z.enum(["json", "csv"]).default("json") }).parse(raw), asOf = q.as_of ?? today();
      const d = await call<{ invoices: InvoiceRow[]; signals: Array<{ student_id: string; failed_recent: number; has_dispute: boolean; unreconciled: number }> }>(db, "fin_revenue_data", { p_tenant_id: c.tenantId, p_as_of: asOf, p_from: asOf, p_to: asOf });
      const analytics = computeRevenueAnalytics({ invoices: d.invoices, as_of: asOf, orders: { total: 0, failed: 0 }, refunds_processed_paise: 0 });
      // Totals and ageing are the school's books. The per-student list is narrowed to the caller's campuses.
      const accounts = await rowsInCampus(db, c, classifyCollectionAccounts(buildAccountRecords(d.invoices, d.signals, asOf)), "student_id");
      const held = accounts.filter((a) => !a.send_reminder && a.classification !== null).length;
      return { format: q.format, data: { as_of: asOf, total_pending_paise: analytics.total_pending_paise, aging: analytics.aging, accounts, held_back_from_reminders: held },
        csv: () => toCsv(["student_id", "balance_paise", "days_past_due", "classification", "send_reminder"], accounts.map((a) => [a.student_id, a.balance_paise, a.days_past_due, a.classification ?? "", a.send_reminder])) };
    },

    async revenueAnalytics(c: Ctx, raw: unknown): Promise<FinResult & { format: string }> {
      const q = z.object({ from: isoDate.optional(), to: isoDate.optional(), format: z.enum(["json", "csv"]).default("json") }).refine((v) => !v.from || !v.to || v.to >= v.from, { message: "to must not be before from" }).parse(raw);
      const to = q.to ?? today(), from = q.from ?? new Date(Date.parse(`${to}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
      const d = await call<{ invoices: InvoiceRow[]; orders: { total: number; failed: number }; refunds_processed_paise: number }>(db, "fin_revenue_data", { p_tenant_id: c.tenantId, p_as_of: to, p_from: from, p_to: to });
      const a = computeRevenueAnalytics({ invoices: d.invoices, as_of: to, orders: d.orders, refunds_processed_paise: d.refunds_processed_paise });
      return { format: q.format, data: { from, to, ...a }, csv: () => toCsv(["class", "demand_paise", "collected_paise", "pending_paise", "collection_rate_pct"], a.by_class.map((x) => [x.class_name, x.demand_paise, x.collected_paise, x.pending_paise, x.collection_rate_pct])) };
    },

    bank: {
      list: async (c: Ctx) => call<Row[]>(db, "fin_bank_accounts_list", { p_tenant_id: c.tenantId }),
      create: async (c: Ctx, raw: unknown) => call<Row>(db, "fin_bank_account_create", { ...b(c), p_data: bankAccountInput.parse(raw) }),
    },

    reconciliation: {
      import: async (c: Ctx, raw: unknown) => {
        const i = importInput.parse(raw);
        const lines = i.format === "csv" ? parseStatementCsv(i.content) : i.lines;
        const sha = createHash("sha256").update(i.format === "csv" ? i.content : JSON.stringify(i.lines)).digest("hex");
        const parsed = z.array(stmtLine).min(1).max(5000).parse(lines);
        return call<Row>(db, "fin_import_statement", { ...b(c), p_bank_account_id: i.bank_account_id, p_filename: i.filename, p_sha256: sha, p_lines: parsed });
      },
      match: async (c: Ctx, raw: unknown) => {
        const i = matchInput.parse(raw);
        const ctx = await call<{ bank_account: { coa_account_code: string }; lines: Array<{ id: string; txn_date: string; reference_no: string | null; description: string; credit_paise: number; debit_paise: number }>; orders: Array<{ id: string; provider: string; provider_order_id: string; provider_payment_id: string | null; amount_paise: number; reported_fee_paise: string | null; reported_tax_paise: string | null }> }>(
          db, "fin_recon_context", { p_tenant_id: c.tenantId, p_bank_account_id: i.bank_account_id });
        const policy = { fee_bps: i.fee_bps ?? DEFAULT_FEE_POLICY.fee_bps, gst_bps_on_fee: i.gst_bps_on_fee ?? DEFAULT_FEE_POLICY.gst_bps_on_fee };
        const result = matchStatementLines(ctx.lines, ctx.orders.map((o) => ({ ...o, reported_fee_paise: o.reported_fee_paise == null ? null : Number(o.reported_fee_paise), reported_tax_paise: o.reported_tax_paise == null ? null : Number(o.reported_tax_paise) })), policy);
        const { rules, byCode } = await chart(c);
        const date = new Map(ctx.lines.map((l) => [l.id, l.txn_date]));
        const matches = result.matches.map((m) => {
          const p = processFinanceEvent({ type: "gateway.settlement_received", source_id: m.line_id, amount_paise: m.gross_paise, gateway_fee_paise: m.fee_paise, tax_paise: m.tax_paise, entry_date: date.get(m.line_id)!, bank_account_code: ctx.bank_account.coa_account_code }, rules, byCode);
          return { ...m, mode: m.mode, journal: p.action === "post" ? { ...p.journal, narration: `Settlement of gateway payment, bank line ${m.line_id}` } : undefined };
        });
        return call<Row>(db, "fin_recon_commit", { ...b(c), p_bank_account_id: i.bank_account_id, p_matches: matches.map((m) => ({ line_id: m.line_id, order_id: m.order_id, mode: m.mode, gross_paise: m.gross_paise, settled_paise: m.settled_paise, fee_paise: m.fee_paise, tax_paise: m.tax_paise, variance_paise: 0, journal: m.journal })), p_exceptions: result.exceptions });
      },
      lines: async (c: Ctx, f: Record<string, string> = {}, page = { limit: 100, offset: 0 }) => call<Row>(db, "fin_recon_lines_list", { p_tenant_id: c.tenantId, p_filters: f, p_limit: page.limit, p_offset: page.offset }),
      resolve: async (c: Ctx, lineId: string, raw: unknown) => {
        const i = resolveInput.parse(raw);
        let journal: Row | null = null;
        if (i.action === "match" && i.post_journal) {
          const ctx = await call<{ bank_account: { coa_account_code: string }; orders: Array<{ id: string; amount_paise: number }> }>(db, "fin_recon_context", { p_tenant_id: c.tenantId, p_bank_account_id: i.bank_account_id });
          const order = ctx.orders.find((o) => o.id === i.gateway_order_id);
          const known = await call<{ items: Array<{ id: string; credit_paise: number }> }>(db, "fin_recon_lines_list", { p_tenant_id: c.tenantId, p_filters: { bank_account_id: i.bank_account_id }, p_limit: 500, p_offset: 0 });
          const settled = known.items.find((l) => l.id === lineId)?.credit_paise;
          const { rules, byCode } = await chart(c);
          // the automatic journal is only posted when it would reproduce the bank's figure exactly; a variance is left for a manual entry
          if (order && settled !== undefined && Number(settled) + i.gateway_fee_paise + i.tax_paise === order.amount_paise) {
            const p = processFinanceEvent({ type: "gateway.settlement_received", source_id: lineId, amount_paise: order.amount_paise, gateway_fee_paise: i.gateway_fee_paise, tax_paise: i.tax_paise, entry_date: i.entry_date ?? today(), bank_account_code: ctx.bank_account.coa_account_code }, rules, byCode);
            if (p.action === "post") journal = { ...p.journal, narration: `Settlement verified by a person, bank line ${lineId}` };
          }
        }
        return call<Row>(db, "fin_recon_resolve", { ...b(c), p_line_id: lineId, p_action: i.action, p_order_id: i.gateway_order_id ?? null, p_fee_paise: i.gateway_fee_paise, p_tax_paise: i.tax_paise, p_note: i.resolution_note, p_journal: journal });
      },
    },

    /** Entry point for school events (payment captured, refund, settlement, payroll). Safe to call twice: the idempotency key is derived from the event. */
    async processEvent(c: Ctx, event: FinanceEvent) {
      const { rules, byCode } = await chart(c);
      const p = processFinanceEvent(event, rules, byCode);
      if (p.action === "ignore") return { posted: false as const, reason: p.reason };
      const r = await postDraft(c, p.journal);
      return { posted: true as const, ...r };
    },
  };
}
