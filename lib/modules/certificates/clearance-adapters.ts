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

/**
 * Module 11 — Fees clearance adapter (read-only over canonical student_invoices).
 * Uses the authoritative generated `balance_paise` column (gross - discount + late_fee - paid)
 * and excludes only `status = 'void'`, so any non-void unpaid obligation blocks clearance
 * regardless of future invoice status labels.
 */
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
        .neq("status", "void")
        .gt("balance_paise", 0);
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
        reason: dueRows.length === 0 ? "No non-void invoice with positive balance_paise found." : `${dueRows.length} unpaid invoice(s) totaling ${totalDuePaise} paise.`,
        supportingReference: dueRows.length > 0 ? String(dueRows[0]!.invoice_no) : null,
        metadata: { unpaid_invoice_count: dueRows.length, total_due_paise: totalDuePaise },
      };
    },
  };
}

/**
 * Module 16 — Library clearance adapter (read-only over canonical library_loans).
 * Separates physical book obligations (`issued`, `lost`, `damaged`) from actual monetary
 * obligations (`fine_status = 'pending'` AND `fine_paise > 0`), so zero-amount fines on
 * returned books do not falsely block clearance.
 */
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
      const loans = data ?? [];
      const unreturned = loans.filter((r) => r.status === "issued");
      const lostOrDamaged = loans.filter((r) => r.status === "lost" || r.status === "damaged");
      const pendingFines = loans.filter((r) => r.fine_status === "pending" && Number(r.fine_paise ?? 0) > 0);
      const pendingFinePaise = pendingFines.reduce((sum, r) => sum + Number(r.fine_paise ?? 0), 0);
      const blocking = [...unreturned, ...lostOrDamaged, ...pendingFines];
      const uniqueBlockingCount = new Set(blocking.map((r) => String(r.id))).size;

      return {
        department: "library",
        departmentLabel: "Library Books & Fines",
        sourceModule: "module_16_library",
        status: uniqueBlockingCount === 0 ? "cleared" : "disputed",
        externalStatus: "verified",
        reason:
          uniqueBlockingCount === 0
            ? "All library items returned and no positive pending fines remain."
            : `${unreturned.length} unreturned, ${lostOrDamaged.length} lost/damaged, ${pendingFines.length} unpaid fine(s) (${pendingFinePaise} paise).`,
        supportingReference: blocking.length > 0 ? String(blocking[0]!.accession_no) : null,
        metadata: {
          unreturned_count: unreturned.length,
          lost_or_damaged_count: lostOrDamaged.length,
          pending_fine_count: pendingFines.length,
          pending_fine_paise: pendingFinePaise,
        },
      };
    },
  };
}

/**
 * Module 15 — Transport clearance adapter (read-only over canonical student_transport_assignments).
 * NOTE: An active transport assignment does NOT prove unpaid dues. The repository currently has NO
 * transport-specific dues/balance table or fee_structure category distinguishing transport invoices
 * from tuition invoices. Therefore:
 *  - No active assignment -> `not_applicable` (`externalStatus: "verified"`).
 *  - Active assignment    -> `pending` (`externalStatus: "pending_integration"`), requiring manual
 *                            transport verification or an authorised waiver; never claims dues exist.
 */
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
          metadata: { active_assignment_count: 0, transport_dues_source: "unavailable" },
        };
      }
      return {
        department: "transport",
        departmentLabel: "School Transport",
        sourceModule: "module_15_transport_pending",
        status: "pending",
        externalStatus: "pending_integration",
        reason:
          "Active transport assignment exists, but no transport-specific dues/balance ledger exists in Module 15 (active assignment does not prove unpaid dues). Confirm transport clearance manually or apply a principal waiver.",
        supportingReference: String(active[0]!.id),
        metadata: {
          active_assignment_count: active.length,
          transport_dues_source: "unavailable",
          dependency_status: "pending",
        },
      };
    },
  };
}

/**
 * Fallback hostel adapter for a school or environment where Module 31 is not wired in.
 * Never fabricates an approval: always returns `pending` with `externalStatus: "pending_integration"`. The default set uses `createHostelClearanceAdapter`.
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

/**
 * Module 31 — Hostel clearance adapter (reads the hostel's own records through its service-only function).
 *  - Never boarded                      -> `not_applicable`.
 *  - Boarded and nothing is outstanding -> `cleared`.
 *  - A live place, an unreturned leave, a blocked charge or an unpaid hostel invoice -> `pending` with the counts, never the details.
 *  - The hostel cannot be reached       -> `pending` (manual), never an invented approval.
 */
export function createHostelClearanceAdapter(db: SupabaseClient): ClearanceAdapter {
  const base = { department: "hostel" as const, departmentLabel: "Hostel & Boarding", sourceModule: "module_31_hostel" };
  return {
    department: "hostel",
    sourceModule: "module_31_hostel",
    async check({ tenantId, studentId }) {
      if (!studentId) return { ...base, status: "pending", externalStatus: "manual", reason: "No linked student record; manual hostel clearance required.", supportingReference: null, metadata: {} };
      const { data, error } = await db.rpc("hst_clearance_v1", { p_tenant_id: tenantId, p_student_id: studentId });
      if (error || !data || typeof data !== "object") return { ...base, status: "pending", externalStatus: "manual", reason: "Hostel check unavailable; retry or verify manually.", supportingReference: null, metadata: { error: "hostel_read_failed" } };
      const d = data as { cleared?: boolean; ever_boarded?: boolean; live_places?: number; open_leaves?: number; billing_blocked?: number; unpaid_invoices?: number };
      const counts = { live_places: Number(d.live_places ?? 0), open_leaves: Number(d.open_leaves ?? 0), billing_blocked: Number(d.billing_blocked ?? 0), unpaid_invoices: Number(d.unpaid_invoices ?? 0) };
      if (d.cleared === true && d.ever_boarded !== true) return { ...base, status: "not_applicable", externalStatus: "verified", reason: "The student has no hostel record.", supportingReference: null, metadata: counts };
      if (d.cleared === true) return { ...base, status: "cleared", externalStatus: "verified", reason: null, supportingReference: null, metadata: counts };
      return { ...base, status: "pending", externalStatus: "verified", reason: "The student still has a hostel place, an open leave or an unpaid hostel charge.", supportingReference: null, metadata: counts };
    },
  };
}

export function createDefaultClearanceAdapters(db: SupabaseClient): Record<ClearanceDepartment, ClearanceAdapter> {
  return {
    fees: createFeesClearanceAdapter(db),
    library: createLibraryClearanceAdapter(db),
    transport: createTransportClearanceAdapter(db),
    hostel: createHostelClearanceAdapter(db),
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
