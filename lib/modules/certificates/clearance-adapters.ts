import type { SupabaseClient } from "@supabase/supabase-js";

export const CLEARANCE_DEPARTMENTS = ["fees", "library", "transport", "hostel", "other"] as const;
export type ClearanceDepartment = (typeof CLEARANCE_DEPARTMENTS)[number];

export const CLEARANCE_STATUSES = ["pending", "cleared", "disputed", "waived", "not_applicable"] as const;
export type ClearanceStatus = (typeof CLEARANCE_STATUSES)[number];

export interface ClearanceCheckResult {
  department: ClearanceDepartment;
  departmentLabel: string;
  sourceModule: string;
  status: ClearanceStatus;
  externalStatus: "verified" | "pending_integration" | "manual";
  reason: string | null;
  supportingReference: string | null;
  metadata: Record<string, unknown>;
}

export interface ClearanceAdapter {
  readonly department: ClearanceDepartment;
  readonly sourceModule: string;
  check(input: { tenantId: string; studentId: string | null; staffId: string | null }): Promise<ClearanceCheckResult>;
}

/** Module 11 — Fees clearance adapter (read-only over canonical student_invoices). */
export function createFeesClearanceAdapter(db: SupabaseClient): ClearanceAdapter {
  return {
    department: "fees",
    sourceModule: "module_11_fees",
    async check({ tenantId, studentId }) {
      if (!studentId) {
        return {
          department: "fees",
          departmentLabel: "Accounts & Fee Dues",
          sourceModule: "module_11_fees",
          status: "pending",
          externalStatus: "manual",
          reason: "No linked student record; manual fee clearance required.",
          supportingReference: null,
          metadata: {},
        };
      }
      const { data, error } = await db
        .from("student_invoices")
        .select("id, invoice_no, balance_paise, status")
        .eq("tenant_id", tenantId)
        .eq("student_id", studentId)
        .in("status", ["open", "partial"]);
      if (error) {
        return {
          department: "fees",
          departmentLabel: "Accounts & Fee Dues",
          sourceModule: "module_11_fees",
          status: "pending",
          externalStatus: "manual",
          reason: "Fees ledger check unavailable; retry or verify manually.",
          supportingReference: null,
          metadata: { error: "ledger_read_failed" },
        };
      }
      const dueRows = (data ?? []).filter((r) => Number(r.balance_paise) > 0);
      const totalDuePaise = dueRows.reduce((sum, r) => sum + Number(r.balance_paise), 0);
      return {
        department: "fees",
        departmentLabel: "Accounts & Fee Dues",
        sourceModule: "module_11_fees",
        status: dueRows.length === 0 ? "cleared" : "disputed",
        externalStatus: "verified",
        reason: dueRows.length === 0 ? "No open fee balance found." : `${dueRows.length} open invoice(s) totaling ${totalDuePaise} paise.`,
        supportingReference: dueRows.length > 0 ? String(dueRows[0]!.invoice_no) : null,
        metadata: { open_invoice_count: dueRows.length, total_due_paise: totalDuePaise },
      };
    },
  };
}

/** Module 16 — Library clearance adapter (read-only over canonical library_loans). */
export function createLibraryClearanceAdapter(db: SupabaseClient): ClearanceAdapter {
  return {
    department: "library",
    sourceModule: "module_16_library",
    async check({ tenantId, studentId, staffId }) {
      const col = studentId ? "student_id" : staffId ? "staff_id" : null;
      const refId = studentId ?? staffId;
      if (!col || !refId) {
        return {
          department: "library",
          departmentLabel: "Library Books & Fines",
          sourceModule: "module_16_library",
          status: "pending",
          externalStatus: "manual",
          reason: "No linked borrower record; manual library clearance required.",
          supportingReference: null,
          metadata: {},
        };
      }
      const { data, error } = await db
        .from("library_loans")
        .select("id, accession_no, status, fine_paise, fine_status")
        .eq("tenant_id", tenantId)
        .eq(col, refId);
      if (error) {
        return {
          department: "library",
          departmentLabel: "Library Books & Fines",
          sourceModule: "module_16_library",
          status: "pending",
          externalStatus: "manual",
          reason: "Library loans check unavailable; retry or verify manually.",
          supportingReference: null,
          metadata: { error: "library_read_failed" },
        };
      }
      const blocking = (data ?? []).filter(
        (r) => r.status === "issued" || r.status === "lost" || r.status === "damaged" || r.fine_status === "pending",
      );
      const pendingFinePaise = blocking
        .filter((r) => r.fine_status === "pending")
        .reduce((sum, r) => sum + Number(r.fine_paise ?? 0), 0);
      return {
        department: "library",
        departmentLabel: "Library Books & Fines",
        sourceModule: "module_16_library",
        status: blocking.length === 0 ? "cleared" : "disputed",
        externalStatus: "verified",
        reason: blocking.length === 0 ? "All library items returned and fines settled." : `${blocking.length} unreturned/damaged item(s) or pending fine(s).`,
        supportingReference: blocking.length > 0 ? String(blocking[0]!.accession_no) : null,
        metadata: { blocking_loan_count: blocking.length, pending_fine_paise: pendingFinePaise },
      };
    },
  };
}

/** Module 15 — Transport clearance adapter (read-only over canonical student_transport_assignments). */
export function createTransportClearanceAdapter(db: SupabaseClient): ClearanceAdapter {
  return {
    department: "transport",
    sourceModule: "module_15_transport",
    async check({ tenantId, studentId }) {
      if (!studentId) {
        return {
          department: "transport",
          departmentLabel: "School Transport",
          sourceModule: "module_15_transport",
          status: "not_applicable",
          externalStatus: "verified",
          reason: "Not applicable for non-student subject.",
          supportingReference: null,
          metadata: {},
        };
      }
      const { data, error } = await db
        .from("student_transport_assignments")
        .select("id, route_id, status")
        .eq("tenant_id", tenantId)
        .eq("student_id", studentId)
        .eq("status", "active");
      if (error) {
        return {
          department: "transport",
          departmentLabel: "School Transport",
          sourceModule: "module_15_transport",
          status: "pending",
          externalStatus: "manual",
          reason: "Transport assignment check unavailable; retry or verify manually.",
          supportingReference: null,
          metadata: { error: "transport_read_failed" },
        };
      }
      const active = data ?? [];
      if (active.length === 0) {
        return {
          department: "transport",
          departmentLabel: "School Transport",
          sourceModule: "module_15_transport",
          status: "not_applicable",
          externalStatus: "verified",
          reason: "No active transport assignment.",
          supportingReference: null,
          metadata: { active_assignment_count: 0 },
        };
      }
      return {
        department: "transport",
        departmentLabel: "School Transport",
        sourceModule: "module_15_transport",
        status: "pending",
        externalStatus: "verified",
        reason: "Active transport assignment must be closed or cleared before TC issuance.",
        supportingReference: String(active[0]!.id),
        metadata: { active_assignment_count: active.length },
      };
    },
  };
}

/**
 * Module 31 — Hostel clearance adapter contract.
 * Hostel Management is NOT implemented in this repository yet (roadmap only).
 * Never fabricates an approval: always returns `pending` with `externalStatus: "pending_integration"`.
 */
export function createPendingHostelClearanceAdapter(): ClearanceAdapter {
  return {
    department: "hostel",
    sourceModule: "module_31_hostel_pending",
    async check() {
      return {
        department: "hostel",
        departmentLabel: "Hostel & Boarding",
        sourceModule: "module_31_hostel_pending",
        status: "pending",
        externalStatus: "pending_integration",
        reason: "Module 31 (Hostel) is not yet implemented; manual clearance or waiver required when enabled.",
        supportingReference: null,
        metadata: { dependency_status: "pending" },
      };
    },
  };
}

export function createDefaultClearanceAdapters(db: SupabaseClient): Record<ClearanceDepartment, ClearanceAdapter> {
  return {
    fees: createFeesClearanceAdapter(db),
    library: createLibraryClearanceAdapter(db),
    transport: createTransportClearanceAdapter(db),
    hostel: createPendingHostelClearanceAdapter(),
    other: {
      department: "other",
      sourceModule: "manual_department",
      async check() {
        return {
          department: "other",
          departmentLabel: "Department Clearance",
          sourceModule: "manual_department",
          status: "pending",
          externalStatus: "manual",
          reason: "Awaiting manual department clearance decision.",
          supportingReference: null,
          metadata: {},
        };
      },
    },
  };
}

/** Returns true when every clearance row satisfies issuance gating. */
export function allClearancesSettled(rows: Array<{ status: string }>): boolean {
  return rows.every((r) => r.status === "cleared" || r.status === "waived" || r.status === "not_applicable");
}
