import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import {
  createEmployeeDocumentSchema,
  createEmploymentEventSchema,
  createFnfSettlementSchema,
  createLoanSchema,
  createPayrollAdjustmentSchema,
  createReimbursementSchema,
  createStatutoryPolicySchema,
  createWorkShiftSchema,
  decideSchema,
  encashLeaveSchema,
  loanRecoverySchema,
  upsertEmployeeRecordSchema,
} from "./schemas";

export interface HrActor {
  tenantId: string;
  userId: string;
  role: string;
}

const HR_ADMIN = new Set(["super_admin", "principal", "admin_staff"]);
const PAYROLL_ADMIN = new Set(["super_admin", "principal", "accountant"]);
const APPROVER = new Set(["super_admin", "principal"]);

function mapErr(error: { code?: string; message?: string }): never {
  const c = error.code ?? "";
  if (c === "P0404") throw new ApiError(404, "not_found", error.message);
  if (c === "P0403") throw new ApiError(403, "forbidden", error.message);
  if (c === "P0409" || c === "23505" || c === "23503") throw new ApiError(409, "conflict", error.message);
  if (c === "P0422" || c === "22023" || c === "23514" || c === "22P02") throw new ApiError(422, "invalid_value", error.message);
  throw new ApiError(500, "server_error");
}

export function createHrService(db: SupabaseClient) {
  async function ownStaffId(actor: HrActor): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", actor.tenantId)
      .eq("user_id", actor.userId)
      .maybeSingle();
    return data ? String(data.id) : null;
  }

  async function listOwnOrAll(actor: HrActor, table: "hr_loans" | "hr_reimbursements") {
    let q = db.from(table).select("*").eq("tenant_id", actor.tenantId);
    if (!HR_ADMIN.has(actor.role) && !PAYROLL_ADMIN.has(actor.role)) {
      const sid = await ownStaffId(actor);
      if (!sid) return [];
      q = q.eq("staff_id", sid);
    }
    const { data, error } = await q.order("created_at", { ascending: false }).limit(500);
    if (error) throw new ApiError(500, "server_error");
    return data ?? [];
  }

  return {
    // Read endpoints for the console lists. Money tables are payroll-only; personal
    // tables (loans, reimbursements) show staff only their own rows.
    async listEmployeeRecords(actor: HrActor) {
      if (!HR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.from("hr_employee_records").select("*").eq("tenant_id", actor.tenantId).order("updated_at", { ascending: false }).limit(500);
      if (error) throw new ApiError(500, "server_error");
      return { items: data ?? [] };
    },
    async listAdjustments(actor: HrActor) {
      if (!PAYROLL_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.from("hr_payroll_adjustments").select("*").eq("tenant_id", actor.tenantId).order("created_at", { ascending: false }).limit(500);
      if (error) throw new ApiError(500, "server_error");
      return { items: data ?? [] };
    },
    async listFnfSettlements(actor: HrActor) {
      if (!PAYROLL_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.from("hr_fnf_settlements").select("*").eq("tenant_id", actor.tenantId).order("created_at", { ascending: false }).limit(500);
      if (error) throw new ApiError(500, "server_error");
      return { items: data ?? [] };
    },
    async listLoans(actor: HrActor) {
      return { items: await listOwnOrAll(actor, "hr_loans") };
    },
    async listReimbursements(actor: HrActor) {
      return { items: await listOwnOrAll(actor, "hr_reimbursements") };
    },

    // Statutory policies
    async listStatutoryPolicies(tenantId: string) {
      const { data, error } = await db.from("hr_statutory_policies").select("*").eq("tenant_id", tenantId).order("policy_code").order("version_number", { ascending: false });
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createStatutoryPolicy(actor: HrActor, input: unknown) {
      if (!APPROVER.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createStatutoryPolicySchema.parse(input);
      const { data: latest } = await db
        .from("hr_statutory_policies")
        .select("version_number")
        .eq("tenant_id", actor.tenantId)
        .eq("policy_code", parsed.policy_code)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { data, error } = await db
        .from("hr_statutory_policies")
        .insert({ tenant_id: actor.tenantId, ...parsed, effective_to: parsed.effective_to ?? null, version_number: Number(latest?.version_number ?? 0) + 1, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },

    // Shifts & extended HR employee records
    async listShifts(tenantId: string) {
      const { data, error } = await db.from("hr_work_shifts").select("*").eq("tenant_id", tenantId).order("code");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
    async createShift(actor: HrActor, input: unknown) {
      if (!HR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createWorkShiftSchema.parse(input);
      const { data, error } = await db.from("hr_work_shifts").insert({ tenant_id: actor.tenantId, ...parsed }).select("*").single();
      if (error) mapErr(error);
      return data;
    },
    async upsertEmployeeRecord(actor: HrActor, input: unknown) {
      if (!HR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = upsertEmployeeRecordSchema.parse(input);
      const { data, error } = await db
        .from("hr_employee_records")
        .upsert({ tenant_id: actor.tenantId, ...parsed, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,staff_id" })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async getSelfProfile(actor: HrActor) {
      const sid = await ownStaffId(actor);
      if (!sid) throw new ApiError(404, "not_found");
      const [rec, evts, loans, claims, docs] = await Promise.all([
        db.from("hr_employee_records").select("*").eq("tenant_id", actor.tenantId).eq("staff_id", sid).maybeSingle(),
        db.from("hr_employment_events").select("*").eq("tenant_id", actor.tenantId).eq("staff_id", sid).order("effective_date", { ascending: false }).limit(50),
        db.from("hr_loans").select("*").eq("tenant_id", actor.tenantId).eq("staff_id", sid).order("created_at", { ascending: false }),
        db.from("hr_reimbursements").select("*").eq("tenant_id", actor.tenantId).eq("staff_id", sid).order("created_at", { ascending: false }),
        db.from("hr_employee_documents").select("id, doc_type, label, created_at").eq("tenant_id", actor.tenantId).eq("staff_id", sid),
      ]);
      return { staff_id: sid, record: rec.data ?? null, events: evts.data ?? [], loans: loans.data ?? [], reimbursements: claims.data ?? [], documents: docs.data ?? [] };
    },
    async recordEmploymentEvent(actor: HrActor, input: unknown) {
      if (!HR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createEmploymentEventSchema.parse(input);
      const { data, error } = await db
        .from("hr_employment_events")
        .insert({ tenant_id: actor.tenantId, ...parsed, recorded_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },

    // Loans & salary advances
    async requestLoan(actor: HrActor, input: unknown) {
      const parsed = createLoanSchema.parse(input);
      if (!HR_ADMIN.has(actor.role)) {
        const sid = await ownStaffId(actor);
        if (!sid || sid !== parsed.staff_id) throw new ApiError(403, "forbidden");
      }
      const { data: dup } = await db.from("hr_loans").select("*").eq("tenant_id", actor.tenantId).eq("idempotency_key", parsed.idempotency_key).maybeSingle();
      if (dup) return { loan: dup, replayed: true };
      const installment = Math.ceil(parsed.principal_paise / parsed.total_installments);
      const { data, error } = await db
        .from("hr_loans")
        .insert({
          tenant_id: actor.tenantId,
          ...parsed,
          installment_paise: installment,
          remaining_paise: parsed.principal_paise,
          requested_by: actor.userId,
        })
        .select("*")
        .single();
      if (error) mapErr(error);
      return { loan: data, replayed: false };
    },
    async decideLoan(actor: HrActor, loanId: string, input: unknown) {
      if (!APPROVER.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = decideSchema.parse(input);
      const { data, error } = await db.rpc("hr_decide_loan", {
        p_tenant_id: actor.tenantId,
        p_loan_id: loanId,
        p_actor_user_id: actor.userId,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
      });
      if (error) mapErr(error);
      return data;
    },
    async recordLoanRecovery(actor: HrActor, loanId: string, input: unknown) {
      if (!PAYROLL_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = loanRecoverySchema.parse(input);
      const { data, error } = await db.rpc("hr_record_loan_recovery", {
        p_tenant_id: actor.tenantId,
        p_loan_id: loanId,
        p_amount_paise: parsed.amount_paise,
        p_idempotency_key: parsed.idempotency_key,
        p_actor_user_id: actor.userId,
        p_payroll_run_id: parsed.payroll_run_id ?? null,
      });
      if (error) mapErr(error);
      return data;
    },

    // Reimbursements
    async submitReimbursement(actor: HrActor, input: unknown) {
      const parsed = createReimbursementSchema.parse(input);
      if (!HR_ADMIN.has(actor.role)) {
        const sid = await ownStaffId(actor);
        if (!sid || sid !== parsed.staff_id) throw new ApiError(403, "forbidden");
      }
      const { data: dup } = await db.from("hr_reimbursements").select("*").eq("tenant_id", actor.tenantId).eq("idempotency_key", parsed.idempotency_key).maybeSingle();
      if (dup) return { claim: dup, replayed: true };
      const { data, error } = await db
        .from("hr_reimbursements")
        .insert({ tenant_id: actor.tenantId, ...parsed, receipt_vault_key: parsed.receipt_vault_key ?? null, requested_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return { claim: data, replayed: false };
    },
    async decideReimbursement(actor: HrActor, claimId: string, input: unknown) {
      if (!APPROVER.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = decideSchema.parse(input);
      const { data, error } = await db.rpc("hr_decide_reimbursement", {
        p_tenant_id: actor.tenantId,
        p_claim_id: claimId,
        p_actor_user_id: actor.userId,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
      });
      if (error) mapErr(error);
      return data;
    },

    // Payroll adjustments, leave encashment, FnF, docs, M12 handoff & HR analytics
    async createAdjustment(actor: HrActor, input: unknown) {
      if (!PAYROLL_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createPayrollAdjustmentSchema.parse(input);
      const { data, error } = await db
        .from("hr_payroll_adjustments")
        .insert({ tenant_id: actor.tenantId, ...parsed, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async encashLeave(actor: HrActor, input: unknown) {
      if (!APPROVER.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = encashLeaveSchema.parse(input);
      const { data, error } = await db.rpc("hr_encash_leave", {
        p_tenant_id: actor.tenantId,
        p_staff_id: parsed.staff_id,
        p_academic_session_id: parsed.academic_session_id,
        p_leave_type: parsed.leave_type,
        p_days: parsed.days,
        p_actor_user_id: actor.userId,
      });
      if (error) mapErr(error);
      return data;
    },
    async createFnfSettlement(actor: HrActor, input: unknown) {
      if (!PAYROLL_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createFnfSettlementSchema.parse(input);
      const { data, error } = await db
        .from("hr_fnf_settlements")
        .insert({ tenant_id: actor.tenantId, ...parsed, notes: parsed.notes ?? null, prepared_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async finalizeFnfSettlement(actor: HrActor, fnfId: string) {
      if (!APPROVER.has(actor.role)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.rpc("hr_finalize_fnf_settlement", {
        p_tenant_id: actor.tenantId,
        p_fnf_id: fnfId,
        p_actor_user_id: actor.userId,
      });
      if (error) mapErr(error);
      return data;
    },
    async addDocumentMetadata(actor: HrActor, input: unknown) {
      if (!HR_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createEmployeeDocumentSchema.parse(input);
      const { data, error } = await db
        .from("hr_employee_documents")
        .insert({ tenant_id: actor.tenantId, ...parsed, uploaded_by: actor.userId })
        .select("*")
        .single();
      if (error) mapErr(error);
      return data;
    },
    async emitPayrollAccountingHandoff(actor: HrActor, runId: string) {
      if (!APPROVER.has(actor.role)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.rpc("hr_emit_payroll_accounting_handoff", {
        p_tenant_id: actor.tenantId,
        p_run_id: runId,
      });
      if (error) mapErr(error);
      return data;
    },
    async getHrSummary(tenantId: string) {
      const [staffRes, loanRes, claimRes, fnfRes] = await Promise.all([
        db.from("staff_profiles").select("status, staff_category").eq("tenant_id", tenantId),
        db.from("hr_loans").select("remaining_paise, status").eq("tenant_id", tenantId).eq("status", "active"),
        db.from("hr_reimbursements").select("amount_paise, status").eq("tenant_id", tenantId).eq("status", "pending"),
        db.from("hr_fnf_settlements").select("net_payable_paise, status").eq("tenant_id", tenantId).eq("status", "draft"),
      ]);
      const staff = staffRes.data ?? [];
      return {
        total_staff: staff.length,
        active_staff: staff.filter((s) => s.status === "active").length,
        exited_staff: staff.filter((s) => s.status === "exited").length,
        active_loans_count: (loanRes.data ?? []).length,
        active_loans_outstanding_paise: (loanRes.data ?? []).reduce((a, b) => a + Number(b.remaining_paise ?? 0), 0),
        pending_reimbursements_count: (claimRes.data ?? []).length,
        pending_reimbursements_paise: (claimRes.data ?? []).reduce((a, b) => a + Number(b.amount_paise ?? 0), 0),
        draft_fnf_count: (fnfRes.data ?? []).length,
      };
    },
  };
}
