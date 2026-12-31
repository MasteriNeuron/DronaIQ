import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { computeTaxPaise, validateBalancedLines } from "./m12-engine";
import {
  createCostCentreSchema,
  createPeriodReopenSchema,
  createRecurringJournalSchema,
  createTaxCodeSchema,
  createVoucherSchema,
  decideSchema,
  runRecurringSchema,
} from "./m12-schemas";

export interface FinanceActor {
  tenantId: string;
  userId: string;
  role: string;
}

const APPROVER_ROLES = new Set(["super_admin", "principal"]);

function mapRpcErr(error: { code?: string; message?: string }, fallback = "server_error"): never {
  const code = error.code ?? "";
  if (code === "P0404") throw new ApiError(404, "not_found", error.message);
  if (code === "P0403") throw new ApiError(403, "forbidden", error.message);
  if (code === "P0409" || code === "P0416" || code === "23505") throw new ApiError(409, "conflict", error.message);
  if (code === "22023" || code === "23514") throw new ApiError(422, "invalid_value", error.message);
  throw new ApiError(500, fallback);
}

export function createFinanceM12Service(db: SupabaseClient) {
  return {
    // Cost centres
    async listCostCentres(tenantId: string) {
      const { data, error } = await db.from("cost_centres").select("*").eq("tenant_id", tenantId).order("campus_code").order("code");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createCostCentre(actor: FinanceActor, input: unknown) {
      const parsed = createCostCentreSchema.parse(input);
      const { data, error } = await db
        .from("cost_centres")
        .insert({ tenant_id: actor.tenantId, ...parsed, parent_id: parsed.parent_id ?? null, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcErr(error);
      return data;
    },

    // GST / TDS tax codes
    async listTaxCodes(tenantId: string) {
      const { data, error } = await db.from("tax_codes").select("*").eq("tenant_id", tenantId).order("tax_type").order("code");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createTaxCode(actor: FinanceActor, input: unknown) {
      const parsed = createTaxCodeSchema.parse(input);
      const { data, error } = await db
        .from("tax_codes")
        .insert({ tenant_id: actor.tenantId, ...parsed, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcErr(error);
      return data;
    },

    // Vouchers (income, expense, payment, receipt, contra)
    async listVouchers(tenantId: string) {
      const { data, error } = await db
        .from("finance_vouchers")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("voucher_date", { ascending: false })
        .limit(100);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createVoucher(actor: FinanceActor, input: unknown) {
      const parsed = createVoucherSchema.parse(input);
      const { data: dup } = await db
        .from("finance_vouchers")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", parsed.idempotency_key)
        .maybeSingle();
      if (dup) return { voucher: dup, replayed: true };

      let taxAmount = 0;
      if (parsed.tax_code_id) {
        const { data: tc } = await db.from("tax_codes").select("rate_bps").eq("tenant_id", actor.tenantId).eq("id", parsed.tax_code_id).maybeSingle();
        if (!tc) throw new ApiError(404, "not_found", "tax_code_id not found");
        taxAmount = computeTaxPaise(parsed.base_amount_paise, Number(tc.rate_bps));
      }
      let tdsAmount = 0;
      if (parsed.tds_code_id) {
        const { data: td } = await db.from("tax_codes").select("rate_bps").eq("tenant_id", actor.tenantId).eq("id", parsed.tds_code_id).maybeSingle();
        if (!td) throw new ApiError(404, "not_found", "tds_code_id not found");
        tdsAmount = computeTaxPaise(parsed.base_amount_paise, Number(td.rate_bps));
      }
      if (tdsAmount > parsed.base_amount_paise + taxAmount) {
        throw new ApiError(422, "invalid_value", "TDS cannot exceed base + tax amount");
      }

      const voucherNo = `VCH-${parsed.voucher_date.replace(/-/g, "").slice(2, 6)}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const { data, error } = await db
        .from("finance_vouchers")
        .insert({
          tenant_id: actor.tenantId,
          voucher_no: voucherNo,
          ...parsed,
          cost_centre_id: parsed.cost_centre_id ?? null,
          party_name: parsed.party_name ?? null,
          tax_code_id: parsed.tax_code_id ?? null,
          tax_amount_paise: taxAmount,
          tds_code_id: parsed.tds_code_id ?? null,
          tds_amount_paise: tdsAmount,
          created_by: actor.userId,
        })
        .select("*")
        .single();
      if (error) mapRpcErr(error);
      return { voucher: data, replayed: false };
    },
    async decideVoucher(actor: FinanceActor, voucherId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = decideSchema.parse(input);
      const { data, error } = await db.rpc("fin_voucher_decide_and_post", {
        p_tenant_id: actor.tenantId,
        p_voucher_id: voucherId,
        p_actor_user_id: actor.userId,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
      });
      if (error) mapRpcErr(error);
      return data;
    },

    // Controlled period reopening
    async requestPeriodReopen(actor: FinanceActor, input: unknown) {
      const parsed = createPeriodReopenSchema.parse(input);
      const { data, error } = await db
        .from("period_reopen_requests")
        .insert({ tenant_id: actor.tenantId, ...parsed, requested_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcErr(error);
      return data;
    },
    async decidePeriodReopen(actor: FinanceActor, requestId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = decideSchema.parse(input);
      const { data, error } = await db.rpc("fin_period_reopen_decide", {
        p_tenant_id: actor.tenantId,
        p_request_id: requestId,
        p_actor_user_id: actor.userId,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
      });
      if (error) mapRpcErr(error);
      return data;
    },

    // Recurring journal templates
    async listRecurringTemplates(tenantId: string) {
      const { data, error } = await db.from("recurring_journal_templates").select("*").eq("tenant_id", tenantId).order("next_run_date");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createRecurringTemplate(actor: FinanceActor, input: unknown) {
      const parsed = createRecurringJournalSchema.parse(input);
      const bal = validateBalancedLines(parsed.lines_json);
      if (!bal.valid) throw new ApiError(422, "unbalanced_journal", bal.error ?? "Lines must balance");
      const { data, error } = await db
        .from("recurring_journal_templates")
        .insert({ tenant_id: actor.tenantId, ...parsed, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcErr(error);
      return data;
    },
    async runRecurringJournals(actor: FinanceActor, input: unknown) {
      const parsed = runRecurringSchema.parse(input ?? {});
      const { data, error } = await db.rpc("fin_run_recurring_journals", {
        p_tenant_id: actor.tenantId,
        p_as_of: parsed.as_of ?? new Date().toISOString().slice(0, 10),
        p_actor_user_id: actor.userId,
      });
      if (error) mapRpcErr(error);
      return data;
    },

    // Consolidation & cash-flow reports
    async getCampusConsolidation(tenantId: string, financialYearId: string, asOf?: string) {
      const { data, error } = await db.rpc("fin_campus_consolidation", {
        p_tenant_id: tenantId,
        p_financial_year_id: financialYearId,
        p_as_of: asOf ?? new Date().toISOString().slice(0, 10),
      });
      if (error) mapRpcErr(error);
      return { financial_year_id: financialYearId, rows: data ?? [] };
    },
    async getCashFlowStatement(tenantId: string, financialYearId: string, asOf?: string) {
      const { data, error } = await db.rpc("fin_cash_flow_statement", {
        p_tenant_id: tenantId,
        p_financial_year_id: financialYearId,
        p_as_of: asOf ?? new Date().toISOString().slice(0, 10),
      });
      if (error) mapRpcErr(error);
      return data;
    },
  };
}
