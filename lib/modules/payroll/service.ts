import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  canEditPayrollSlip,
  canExportPayrollBankCsv,
  canTransitionPayrollRun,
  computePayrollSlip,
  daysInPayMonth,
  exportPayrollBankCsv,
  type SalaryStructureInput,
} from "./engine";
import {
  createSalaryStructureSchema,
  generatePayrollRunSchema,
  patchPayrollSlipSchema,
} from "./schemas";

const PAYROLL_ADMIN_ROLES = new Set(["super_admin", "principal", "accountant"]);

export function createPayrollService(db: SupabaseClient) {
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  async function recomputeRunTotals(tenantId: string, runId: string): Promise<void> {
    const { data: slips, error } = await db
      .from("payroll_slips")
      .select("gross_paise, total_deductions_paise, net_pay_paise")
      .eq("tenant_id", tenantId)
      .eq("payroll_run_id", runId);

    if (error) throw new ApiError(500, "server_error");

    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;
    for (const s of slips ?? []) {
      totalGross += Number(s.gross_paise);
      totalDed += Number(s.total_deductions_paise);
      totalNet += Number(s.net_pay_paise);
    }

    await db
      .from("payroll_runs")
      .update({
        total_gross_paise: totalGross,
        total_deductions_paise: totalDed,
        total_net_paise: totalNet,
        updated_at: new Date().toISOString(),
      })
      .eq("tenant_id", tenantId)
      .eq("id", runId);
  }

  return {
    // -----------------------------------------------------------------------
    // Salary Structures
    // -----------------------------------------------------------------------
    async listStructures(actor: CampusOpsActor, filters: { staff_id?: string; active_only?: boolean } = {}) {
      let query = db
        .from("staff_salary_structures")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("effective_from", { ascending: false });

      if (PAYROLL_ADMIN_ROLES.has(actor.role)) {
        if (filters.staff_id) query = query.eq("staff_id", filters.staff_id);
      } else {
        const myStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!myStaffId) return [];
        query = query.eq("staff_id", myStaffId);
      }

      if (filters.active_only) query = query.eq("is_active", true);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async upsertStructure(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createSalaryStructureSchema.parse(input);
      const nowIso = new Date().toISOString();

      // Deactivate previous active salary structure for this staff member
      await db
        .from("staff_salary_structures")
        .update({ is_active: false, updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("staff_id", parsed.staff_id)
        .eq("is_active", true);

      const { data, error } = await db
        .from("staff_salary_structures")
        .insert({
          tenant_id: actor.tenantId,
          staff_id: parsed.staff_id,
          effective_from: parsed.effective_from,
          is_active: true,
          basic_paise: parsed.basic_paise,
          hra_paise: parsed.hra_paise,
          da_paise: parsed.da_paise,
          special_allowance_paise: parsed.special_allowance_paise,
          pf_applicable: parsed.pf_applicable,
          esic_applicable: parsed.esic_applicable,
          pt_state_code: parsed.pt_state_code,
          tds_monthly_paise: parsed.tds_monthly_paise,
          pan_number: parsed.pan_number ?? null,
          pf_uan: parsed.pf_uan ?? null,
          esic_number: parsed.esic_number ?? null,
          bank_account_last4: parsed.bank_account_last4 ?? null,
          bank_ifsc: parsed.bank_ifsc ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid staff_id");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.payroll_structure.created",
        resourceType: "staff_salary_structures",
        resourceId: data.id as string,
        ipHash,
        metadata: { staff_id: parsed.staff_id, effective_from: parsed.effective_from },
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // Payroll Runs & Slips
    // -----------------------------------------------------------------------
    async listRuns(tenantId: string, filters: { pay_year?: number; status?: string } = {}) {
      let query = db
        .from("payroll_runs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("pay_year", { ascending: false })
        .order("pay_month", { ascending: false });

      if (filters.pay_year) query = query.eq("pay_year", filters.pay_year);
      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async getRunById(tenantId: string, runId: string) {
      const { data: run, error } = await db
        .from("payroll_runs")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("id", runId)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!run) throw new ApiError(404, "not_found");

      const { data: slips, error: slipErr } = await db
        .from("payroll_slips")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("payroll_run_id", runId)
        .order("created_at", { ascending: true });

      if (slipErr) throw new ApiError(500, "server_error");

      return { run, slips: slips ?? [] };
    },

    async generateRun(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = generatePayrollRunSchema.parse(input);
      const workingDays = parsed.working_days ?? daysInPayMonth(parsed.pay_year, parsed.pay_month);

      // Load active structures for active staff
      const { data: structures, error: strErr } = await db
        .from("staff_salary_structures")
        .select("*, staff_profiles!inner(id, status)")
        .eq("tenant_id", actor.tenantId)
        .eq("is_active", true)
        .eq("staff_profiles.status", "active");

      if (strErr) throw new ApiError(500, "server_error");
      if (!structures || structures.length === 0) {
        throw new ApiError(422, "no_salary_structures", "No active salary structures found");
      }

      const monthStart = `${parsed.pay_year}-${String(parsed.pay_month).padStart(2, "0")}-01`;
      const monthEnd = `${parsed.pay_year}-${String(parsed.pay_month).padStart(2, "0")}-${String(daysInPayMonth(parsed.pay_year, parsed.pay_month)).padStart(2, "0")}`;

      // Pull absent attendance rows in this month to auto-suggest LOP days
      const { data: attendance } = await db
        .from("staff_attendance_records")
        .select("staff_id, status")
        .eq("tenant_id", actor.tenantId)
        .gte("attendance_date", monthStart)
        .lte("attendance_date", monthEnd)
        .in("status", ["absent", "half_day"]);

      const autoLopMap = new Map<string, number>();
      for (const rec of attendance ?? []) {
        const sid = rec.staff_id as string;
        const delta = rec.status === "absent" ? 1 : 0.5;
        autoLopMap.set(sid, (autoLopMap.get(sid) ?? 0) + delta);
      }

      const { data: run, error: runErr } = await db
        .from("payroll_runs")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          pay_year: parsed.pay_year,
          pay_month: parsed.pay_month,
          status: "draft",
          prepared_by: actor.userId,
        })
        .select("*")
        .single();

      if (runErr) {
        if (runErr.code === "23505") {
          throw new ApiError(409, "conflict", `Payroll run already exists for ${parsed.pay_year}-${parsed.pay_month}`);
        }
        if (runErr.code === "23503") {
          throw new ApiError(422, "invalid_reference", "Invalid academic_session_id");
        }
        throw new ApiError(500, "server_error");
      }

      const slipRows = structures.map((row) => {
        const staffId = row.staff_id as string;
        const lopDays = parsed.lop_overrides?.[staffId] ?? autoLopMap.get(staffId) ?? 0;
        const structureInput: SalaryStructureInput = {
          basic_paise: Number(row.basic_paise),
          hra_paise: Number(row.hra_paise),
          da_paise: Number(row.da_paise),
          special_allowance_paise: Number(row.special_allowance_paise),
          pf_applicable: Boolean(row.pf_applicable),
          esic_applicable: Boolean(row.esic_applicable),
          pt_state_code: String(row.pt_state_code ?? "UP"),
          tds_monthly_paise: Number(row.tds_monthly_paise),
        };
        const computed = computePayrollSlip({
          structure: structureInput,
          workingDays,
          lopDays,
          payMonth: parsed.pay_month,
        });

        return {
          tenant_id: actor.tenantId,
          payroll_run_id: run.id as string,
          staff_id: staffId,
          working_days: computed.working_days,
          paid_days: computed.paid_days,
          lop_days: computed.lop_days,
          earnings_json: computed.earnings_json,
          deductions_json: computed.deductions_json,
          manual_adjustment_paise: computed.manual_adjustment_paise,
          gross_paise: computed.gross_paise,
          total_deductions_paise: computed.total_deductions_paise,
          net_pay_paise: computed.net_pay_paise,
        };
      });

      const { data: slips, error: slipErr } = await db
        .from("payroll_slips")
        .insert(slipRows)
        .select("*");

      if (slipErr) throw new ApiError(500, "server_error");

      await recomputeRunTotals(actor.tenantId, run.id as string);
      const { data: updatedRun } = await db
        .from("payroll_runs")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", run.id as string)
        .single();

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.payroll_run.generated",
        resourceType: "payroll_runs",
        resourceId: run.id as string,
        ipHash,
        metadata: { pay_year: parsed.pay_year, pay_month: parsed.pay_month, slip_count: slipRows.length },
      });

      return { run: updatedRun ?? run, slips: slips ?? [] };
    },

    async updateSlip(
      actor: CampusOpsActor,
      runId: string,
      slipId: string,
      input: unknown,
      ipHash?: string,
    ) {
      const parsed = patchPayrollSlipSchema.parse(input);

      const { data: run, error: runErr } = await db
        .from("payroll_runs")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", runId)
        .maybeSingle();

      if (runErr) throw new ApiError(500, "server_error");
      if (!run) throw new ApiError(404, "not_found", "Payroll run not found");

      if (!canEditPayrollSlip(run.status as string)) {
        throw new ApiError(
          409,
          "payroll_run_locked",
          `Cannot modify slips when payroll run is '${run.status}'`,
        );
      }

      const { data: slip, error: slipErr } = await db
        .from("payroll_slips")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("payroll_run_id", runId)
        .eq("id", slipId)
        .maybeSingle();

      if (slipErr) throw new ApiError(500, "server_error");
      if (!slip) throw new ApiError(404, "not_found", "Payroll slip not found");

      const { data: structure, error: strErr } = await db
        .from("staff_salary_structures")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("staff_id", slip.staff_id as string)
        .eq("is_active", true)
        .maybeSingle();

      if (strErr) throw new ApiError(500, "server_error");
      if (!structure) throw new ApiError(422, "no_salary_structure");

      const lopDays = parsed.lop_days !== undefined ? parsed.lop_days : Number(slip.lop_days);
      const manualAdj =
        parsed.manual_adjustment_paise !== undefined
          ? parsed.manual_adjustment_paise
          : Number(slip.manual_adjustment_paise);

      const recomputed = computePayrollSlip({
        structure: {
          basic_paise: Number(structure.basic_paise),
          hra_paise: Number(structure.hra_paise),
          da_paise: Number(structure.da_paise),
          special_allowance_paise: Number(structure.special_allowance_paise),
          pf_applicable: Boolean(structure.pf_applicable),
          esic_applicable: Boolean(structure.esic_applicable),
          pt_state_code: String(structure.pt_state_code ?? "UP"),
          tds_monthly_paise: Number(structure.tds_monthly_paise),
        },
        workingDays: Number(slip.working_days),
        lopDays,
        payMonth: Number(run.pay_month),
        manualAdjustmentPaise: manualAdj,
      });

      const { data: updated, error: updErr } = await db
        .from("payroll_slips")
        .update({
          paid_days: recomputed.paid_days,
          lop_days: recomputed.lop_days,
          earnings_json: recomputed.earnings_json,
          deductions_json: recomputed.deductions_json,
          manual_adjustment_paise: recomputed.manual_adjustment_paise,
          adjustment_note:
            parsed.adjustment_note !== undefined ? parsed.adjustment_note : slip.adjustment_note,
          gross_paise: recomputed.gross_paise,
          total_deductions_paise: recomputed.total_deductions_paise,
          net_pay_paise: recomputed.net_pay_paise,
          verified_by: actor.userId,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", slipId)
        .select("*")
        .single();

      if (updErr) throw new ApiError(500, "server_error");

      await recomputeRunTotals(actor.tenantId, runId);

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.payroll_slip.updated",
        resourceType: "payroll_slips",
        resourceId: slipId,
        ipHash,
        metadata: { payroll_run_id: runId, lop_days: recomputed.lop_days, net_pay_paise: recomputed.net_pay_paise },
      });

      return updated;
    },

    async transitionRun(
      actor: CampusOpsActor,
      runId: string,
      action: "submit" | "approve" | "lock",
      ipHash?: string,
    ) {
      const { data: run, error: fetchErr } = await db
        .from("payroll_runs")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", runId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!run) throw new ApiError(404, "not_found");

      const check = canTransitionPayrollRun(run.status as string, action, actor.role);
      if (!check.ok) {
        throw new ApiError(
          check.statusCode,
          check.statusCode === 403 ? "forbidden" : "invalid_transition",
          check.reason,
        );
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, unknown> = {
        status: check.nextStatus,
        updated_at: nowIso,
      };
      if (action === "approve") patch.approved_by = actor.userId;
      if (action === "lock") patch.locked_at = nowIso;

      // compare-and-set on the status we validated, so a double submit or a concurrent approve cannot apply the same transition twice
      const { data, error } = await db
        .from("payroll_runs")
        .update(patch)
        .eq("tenant_id", actor.tenantId)
        .eq("id", runId)
        .eq("status", run.status as string)
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(409, "invalid_transition", "Payroll run was changed by someone else; reload and try again");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: `hr.payroll_run.${action}`,
        resourceType: "payroll_runs",
        resourceId: runId,
        ipHash,
        metadata: { status: check.nextStatus },
      });

      return data;
    },

    async exportBankCsv(actor: CampusOpsActor, runId: string, ipHash?: string): Promise<string> {
      const { data: run, error: runErr } = await db
        .from("payroll_runs")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", runId)
        .maybeSingle();

      if (runErr) throw new ApiError(500, "server_error");
      if (!run) throw new ApiError(404, "not_found");

      if (!canExportPayrollBankCsv(run.status as string)) {
        throw new ApiError(
          409,
          "payroll_not_approved",
          "NEFT bank CSV can only be exported when payroll run is approved or locked",
        );
      }

      const { data: slips, error: slipErr } = await db
        .from("payroll_slips")
        .select("id, staff_id, net_pay_paise, staff_profiles!inner(employee_code, full_name)")
        .eq("tenant_id", actor.tenantId)
        .eq("payroll_run_id", runId);

      if (slipErr) throw new ApiError(500, "server_error");

      const { data: structures } = await db
        .from("staff_salary_structures")
        .select("staff_id, bank_ifsc, bank_account_last4")
        .eq("tenant_id", actor.tenantId)
        .eq("is_active", true);

      const bankByStaff = new Map<string, { bank_ifsc: string | null; bank_account_last4: string | null }>();
      for (const s of structures ?? []) {
        bankByStaff.set(s.staff_id as string, {
          bank_ifsc: (s.bank_ifsc as string | null) ?? null,
          bank_account_last4: (s.bank_account_last4 as string | null) ?? null,
        });
      }

      const payPeriod = `${run.pay_year}-${String(run.pay_month).padStart(2, "0")}`;
      const rows = (slips ?? []).map((sl) => {
        const staff = sl.staff_profiles as unknown as { employee_code: string; full_name: string };
        const bank = bankByStaff.get(sl.staff_id as string);
        return {
          employee_code: staff.employee_code,
          full_name: staff.full_name,
          bank_ifsc: bank?.bank_ifsc ?? null,
          bank_account_last4: bank?.bank_account_last4 ?? null,
          net_pay_paise: Number(sl.net_pay_paise),
          pay_period: payPeriod,
          reference_no: `SAL-${payPeriod}-${staff.employee_code}`,
        };
      });

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.payroll_run.bank_csv_exported",
        resourceType: "payroll_runs",
        resourceId: runId,
        ipHash,
        metadata: { row_count: rows.length },
      });

      return exportPayrollBankCsv(rows);
    },

    async listMySlips(actor: CampusOpsActor) {
      const myStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
      if (!myStaffId) return [];

      const { data, error } = await db
        .from("payroll_slips")
        .select("*, payroll_runs!inner(id, pay_year, pay_month, status, locked_at)")
        .eq("tenant_id", actor.tenantId)
        .eq("staff_id", myStaffId)
        .in("payroll_runs.status", ["approved", "locked"])
        .order("created_at", { ascending: false });

      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
  };
}
