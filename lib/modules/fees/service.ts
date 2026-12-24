import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import { assertNoCardCredentials, computeAgingBuckets, validateInstallmentSchedule } from "./engine";
import {
  createAdjustmentSchema,
  createConcessionPolicySchema,
  createFeeAssignmentSchema,
  createFeeHeadSchema,
  createInstallmentSchema,
  createWaiverRequestSchema,
  decisionSchema,
  feeStructureInputSchema,
  generateDemandsSchema,
  reconcileSettlementSchema,
  recordPaymentSchema,
  reversePaymentSchema,
} from "./schemas";

export interface FeesActor {
  tenantId: string;
  userId: string;
  role: string;
}

const FINANCE_ADMIN = new Set(["super_admin", "principal", "accountant"]);
const OFFICE_ROLES = new Set(["super_admin", "principal", "admin_staff", "accountant"]);
const APPROVER_ROLES = new Set(["super_admin", "principal"]);

function mapRpcError(error: { code?: string; message?: string }, fallback = "server_error"): never {
  const code = error.code ?? "";
  if (code === "P0404") throw new ApiError(404, "not_found", error.message);
  if (code === "P0403") throw new ApiError(403, "forbidden", error.message);
  if (code === "P0409" || code === "23505") throw new ApiError(409, "conflict", error.message);
  if (code === "P0422" || code === "22023" || code === "23514") throw new ApiError(422, "invalid_value", error.message);
  throw new ApiError(500, fallback);
}

export function createFeesService(db: SupabaseClient) {
  async function resolveAccessibleStudentIds(actor: FeesActor): Promise<string[]> {
    if (actor.role === "parent") {
      const { data: g } = await db.from("guardians").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
      const gids = (g ?? []).map((x) => String(x.id));
      if (gids.length === 0) return [];
      const { data: links } = await db.from("student_guardians").select("student_id").eq("tenant_id", actor.tenantId).in("guardian_id", gids);
      return [...new Set((links ?? []).map((l) => String(l.student_id)))];
    }
    if (actor.role === "student") {
      const { data: s } = await db.from("students").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
      return (s ?? []).map((x) => String(x.id));
    }
    return [];
  }

  async function assertStudentReadable(actor: FeesActor, studentId: string): Promise<void> {
    if (OFFICE_ROLES.has(actor.role) || actor.role === "trustee") return;
    if (actor.role === "parent" || actor.role === "student") {
      const allowed = await resolveAccessibleStudentIds(actor);
      if (allowed.includes(studentId)) return;
    }
    // Always 404 to avoid leaking student existence across tenants/families.
    throw new ApiError(404, "not_found");
  }

  return {
    // -----------------------------------------------------------------------
    // 1. Fee Heads, Structures, Installments & Assignments
    // -----------------------------------------------------------------------
    async listHeads(tenantId: string) {
      const { data, error } = await db.from("fee_heads").select("*").eq("tenant_id", tenantId).order("category").order("code");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createHead(actor: FeesActor, input: unknown) {
      const parsed = createFeeHeadSchema.parse(input);
      const { data, error } = await db
        .from("fee_heads")
        .insert({ tenant_id: actor.tenantId, ...parsed, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcError(error);
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "fees.head.created",
        resourceType: "fee_heads",
        resourceId: String(data.id),
      });
      return data;
    },

    async listStructures(tenantId: string) {
      const { data, error } = await db
        .from("fee_structures")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("academic_year", { ascending: false })
        .order("name");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createStructure(actor: FeesActor, input: unknown) {
      const parsed = feeStructureInputSchema.parse(input);
      const totalPaise = parsed.components.reduce((acc, c) => acc + c.amount_paise, 0);
      const { data, error } = await db
        .from("fee_structures")
        .insert({
          tenant_id: actor.tenantId,
          name: parsed.name,
          academic_year: parsed.academic_year,
          class_label: parsed.class_label ?? null,
          academic_session_id: parsed.academic_session_id ?? null,
          class_id: parsed.class_id ?? null,
          campus_code: parsed.campus_code,
          components: parsed.components,
          total_paise: totalPaise,
          late_fee_rule: parsed.late_fee_rule,
          sibling_discount_rule: parsed.sibling_discount_rule,
          reminder_offsets: parsed.reminder_offsets,
        })
        .select("*")
        .single();
      if (error) mapRpcError(error);
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "fees.structure.created",
        resourceType: "fee_structures",
        resourceId: String(data.id),
        metadata: { total_paise: totalPaise },
      });
      return data;
    },

    async setInstallments(actor: FeesActor, input: unknown) {
      const parsed = createInstallmentSchema.parse(input);
      const { data: struct } = await db
        .from("fee_structures")
        .select("id, total_paise")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.fee_structure_id)
        .maybeSingle();
      if (!struct) throw new ApiError(404, "not_found");
      const check = validateInstallmentSchedule(Number(struct.total_paise), parsed.installments);
      if (!check.valid) throw new ApiError(422, "invalid_installments", check.errors.join("; "));

      const rows = parsed.installments.map((inst) => ({
        tenant_id: actor.tenantId,
        fee_structure_id: parsed.fee_structure_id,
        ...inst,
      }));
      const { data, error } = await db
        .from("fee_plan_installments")
        .upsert(rows, { onConflict: "tenant_id,fee_structure_id,installment_no" })
        .select("*");
      if (error) mapRpcError(error);
      return data ?? [];
    },

    async createAssignment(actor: FeesActor, input: unknown) {
      const parsed = createFeeAssignmentSchema.parse(input);
      const { data, error } = await db
        .from("fee_assignments")
        .insert({
          tenant_id: actor.tenantId,
          fee_structure_id: parsed.fee_structure_id,
          academic_session_id: parsed.academic_session_id,
          scope: parsed.scope,
          campus_code: parsed.campus_code,
          class_id: parsed.class_id ?? null,
          student_id: parsed.student_id ?? null,
          assigned_by: actor.userId,
        })
        .select("*")
        .single();
      if (error) mapRpcError(error);
      return data;
    },

    // -----------------------------------------------------------------------
    // 2. Demands, Payments, Receipts & Reversals
    // -----------------------------------------------------------------------
    async generateDemands(actor: FeesActor, input: unknown) {
      const parsed = generateDemandsSchema.parse(input);
      const { data, error } = await db.rpc("fee_generate_demands", {
        p_tenant_id: actor.tenantId,
        p_fee_structure_id: parsed.fee_structure_id,
        p_student_ids: parsed.student_ids,
        p_period_label: parsed.period_label,
        p_due_date: parsed.due_date,
        p_actor_user_id: actor.userId,
        p_academic_session_id: parsed.academic_session_id ?? null,
        p_class_id: parsed.class_id ?? null,
        p_campus_code: parsed.campus_code,
        p_installment_id: parsed.installment_id ?? null,
      });
      if (error) mapRpcError(error);
      return data;
    },

    async recordPayment(actor: FeesActor, input: unknown) {
      assertNoCardCredentials(input);
      const parsed = recordPaymentSchema.parse(input);
      const { data, error } = await db.rpc("fee_record_payment_v2", {
        p_tenant_id: actor.tenantId,
        p_student_id: parsed.student_id,
        p_amount_paise: parsed.amount_paise,
        p_method: parsed.method,
        p_idempotency_key: parsed.idempotency_key,
        p_actor_user_id: actor.userId,
        p_provider: parsed.provider ?? null,
        p_provider_txn_id: parsed.provider_txn_id ?? null,
        p_reference_no: parsed.reference_no ?? null,
        p_bank_name: parsed.bank_name ?? null,
        p_instrument_date: parsed.instrument_date ?? null,
        p_target_invoice_id: parsed.target_invoice_id ?? null,
      });
      if (error) mapRpcError(error);
      return data;
    },

    async reversePayment(actor: FeesActor, paymentId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin approval is required to reverse a payment.");
      }
      const parsed = reversePaymentSchema.parse(input);
      const { data, error } = await db.rpc("fee_reverse_payment", {
        p_tenant_id: actor.tenantId,
        p_payment_id: paymentId,
        p_actor_user_id: actor.userId,
        p_reason: parsed.reason,
      });
      if (error) mapRpcError(error);
      return data;
    },

    // -----------------------------------------------------------------------
    // 3. Concessions, Waivers, Adjustments & Disputes (Maker-Checker)
    // -----------------------------------------------------------------------
    async listConcessionPolicies(tenantId: string) {
      const { data, error } = await db.from("fee_concession_policies").select("*").eq("tenant_id", tenantId).order("code");
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createConcessionPolicy(actor: FeesActor, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createConcessionPolicySchema.parse(input);
      const { data, error } = await db
        .from("fee_concession_policies")
        .insert({ tenant_id: actor.tenantId, ...parsed, max_cap_paise: parsed.max_cap_paise ?? null, created_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcError(error);
      return data;
    },

    async requestWaiver(actor: FeesActor, input: unknown) {
      const parsed = createWaiverRequestSchema.parse(input);
      const { data: dup } = await db
        .from("fee_waiver_requests")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", parsed.idempotency_key)
        .maybeSingle();
      if (dup) return { waiver: dup, replayed: true };
      const { data, error } = await db
        .from("fee_waiver_requests")
        .insert({
          tenant_id: actor.tenantId,
          ...parsed,
          concession_policy_id: parsed.concession_policy_id ?? null,
          requested_by: actor.userId,
        })
        .select("*")
        .single();
      if (error) mapRpcError(error);
      return { waiver: data, replayed: false };
    },

    async decideWaiver(actor: FeesActor, waiverId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = decisionSchema.parse(input);
      const { data, error } = await db.rpc("fee_decide_waiver", {
        p_tenant_id: actor.tenantId,
        p_waiver_id: waiverId,
        p_actor_user_id: actor.userId,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
      });
      if (error) mapRpcError(error);
      return data;
    },

    async requestAdjustment(actor: FeesActor, input: unknown) {
      const parsed = createAdjustmentSchema.parse(input);
      const { data: dup } = await db
        .from("fee_adjustments")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", parsed.idempotency_key)
        .maybeSingle();
      if (dup) return { adjustment: dup, replayed: true };
      const { data, error } = await db
        .from("fee_adjustments")
        .insert({ tenant_id: actor.tenantId, ...parsed, requested_by: actor.userId })
        .select("*")
        .single();
      if (error) mapRpcError(error);
      return { adjustment: data, replayed: false };
    },

    async decideAdjustment(actor: FeesActor, adjustmentId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = decisionSchema.parse(input);
      const { data, error } = await db.rpc("fee_decide_adjustment", {
        p_tenant_id: actor.tenantId,
        p_adjustment_id: adjustmentId,
        p_actor_user_id: actor.userId,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
      });
      if (error) mapRpcError(error);
      return data;
    },

    // -----------------------------------------------------------------------
    // 4. Student/Parent Statements, Receipts, No-Dues (M25) & Reconciliation
    // -----------------------------------------------------------------------
    async getStudentStatement(actor: FeesActor, studentId: string, asOfIso?: string) {
      await assertStudentReadable(actor, studentId);
      const asOf = asOfIso ?? new Date().toISOString().slice(0, 10);
      const [invRes, payRes, rcRes, ledRes] = await Promise.all([
        db.from("student_invoices").select("*").eq("tenant_id", actor.tenantId).eq("student_id", studentId).order("due_date"),
        db.from("fee_payments").select("*").eq("tenant_id", actor.tenantId).eq("student_id", studentId).order("received_at", { ascending: false }).limit(100),
        db.from("fee_receipts").select("*").eq("tenant_id", actor.tenantId).eq("student_id", studentId).order("issued_at", { ascending: false }).limit(100),
        db.from("fee_ledger_entries").select("*").eq("tenant_id", actor.tenantId).eq("student_id", studentId).order("created_at", { ascending: false }).limit(200),
      ]);
      const invoices = (invRes.data ?? []) as Array<{ due_date: string; balance_paise: number; status: string }>;
      const aging = computeAgingBuckets(
        invoices.map((i) => ({ due_date: String(i.due_date), balance_paise: Number(i.balance_paise ?? 0), status: String(i.status) })),
        asOf,
      );
      return {
        student_id: studentId,
        as_of: asOf,
        invoices: invRes.data ?? [],
        payments: payRes.data ?? [],
        receipts: rcRes.data ?? [],
        ledger_entries: ledRes.data ?? [],
        aging,
      };
    },

    async getNoDuesStatus(actor: FeesActor, studentId: string, asOfIso?: string) {
      await assertStudentReadable(actor, studentId);
      const { data, error } = await db.rpc("fee_get_no_dues_status", {
        p_tenant_id: actor.tenantId,
        p_student_id: studentId,
        p_as_of: asOfIso ?? new Date().toISOString().slice(0, 10),
      });
      if (error) mapRpcError(error);
      return data;
    },

    async reconcileSettlement(actor: FeesActor, input: unknown) {
      if (!FINANCE_ADMIN.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = reconcileSettlementSchema.parse(input);
      const { data, error } = await db.rpc("fee_reconcile_settlement", {
        p_tenant_id: actor.tenantId,
        p_provider: parsed.provider,
        p_period_start: parsed.period_start,
        p_period_end: parsed.period_end,
        p_lines: parsed.lines,
        p_actor_user_id: actor.userId,
      });
      if (error) mapRpcError(error);
      return data;
    },

    async listReconciliationRuns(tenantId: string) {
      const { data, error } = await db
        .from("fee_reconciliation_runs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
  };
}
