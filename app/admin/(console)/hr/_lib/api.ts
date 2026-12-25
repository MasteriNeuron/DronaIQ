export type StaffCategory = "teaching" | "non_teaching" | "admin";
export type StaffStatus = "active" | "on_leave" | "exited";
export type EmploymentType = "permanent" | "probation" | "contract" | "part_time" | "visiting";
export type EmploymentEventType =
  | "joining"
  | "confirmation"
  | "transfer"
  | "promotion"
  | "salary_revision"
  | "suspension"
  | "resignation"
  | "separation"
  | "retirement";

export type LeaveType = "cl" | "sl" | "el" | "maternity" | "paternity" | "lwp";
export type PayrollRunStatus = "draft" | "pending_approval" | "approved" | "locked";

export interface StaffMember {
  id: string;
  employee_code: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  designation?: string | null;
  department?: string | null;
  staff_category: StaffCategory;
  joining_date?: string | null;
  status: StaffStatus;
}

export interface HrEmployeeRecord {
  id?: string;
  staff_id: string;
  manager_staff_id?: string | null;
  campus_code?: string;
  employment_type?: EmploymentType;
  pay_grade?: string | null;
  confirmation_date?: string | null;
  work_shift_id?: string | null;
  pan_last4?: string | null;
  bank_ifsc?: string | null;
  bank_account_last4?: string | null;
  uan_ref?: string | null;
  esic_ref?: string | null;
}

export interface EmploymentEventRecord {
  id: string;
  staff_id: string;
  event_type: EmploymentEventType | string;
  effective_date: string;
  details_json?: Record<string, unknown>;
  created_at?: string;
}

export interface EmployeeDocumentRecord {
  id: string;
  staff_id: string;
  doc_type: string;
  label: string;
  storage_key: string;
  created_at?: string;
}

export interface WorkShiftRecord {
  id: string;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
  break_minutes: number;
  min_full_day_minutes: number;
  overtime_threshold_minutes: number;
}

export interface StatutoryPolicyRecord {
  id: string;
  policy_code: string;
  effective_from: string;
  effective_to?: string | null;
  epf_wage_cap_paise: number;
  epf_employee_bps: number;
  epf_employer_bps: number;
  esic_gross_ceiling_paise: number;
  esic_employee_bps: number;
  esic_employer_bps: number;
  gratuity_min_years: number;
  gratuity_max_paise: number;
}

export interface StaffAttendanceRow {
  id?: string;
  staff_id: string;
  date: string;
  status: string;
  check_in_at?: string | null;
  check_out_at?: string | null;
  remarks?: string | null;
}

export interface LeavePolicyRecord {
  id: string;
  academic_session_id: string;
  leave_type: LeaveType | string;
  name: string;
  annual_quota: number;
  max_carry_forward: number;
  requires_document_after_days?: number | null;
  is_paid: boolean;
}

export interface LeaveBalanceRecord {
  id?: string;
  staff_id: string;
  academic_session_id?: string;
  leave_type: LeaveType | string;
  allocated_days?: number;
  used_days?: number;
  remaining_days?: number;
  balance_days?: number;
}

export interface LeaveRequestRecord {
  id: string;
  staff_id: string;
  academic_session_id: string;
  leave_type: LeaveType | string;
  starts_on: string;
  ends_on: string;
  is_half_day?: boolean;
  days_count?: number;
  reason: string;
  status: string;
  review_note?: string | null;
  created_at?: string;
}

export interface SalaryStructureRecord {
  id: string;
  staff_id: string;
  effective_from: string;
  basic_paise: number;
  hra_paise: number;
  da_paise: number;
  special_allowance_paise: number;
  pf_applicable: boolean;
  esic_applicable: boolean;
  pt_state_code: string;
  tds_monthly_paise: number;
  bank_account_last4?: string | null;
  bank_ifsc?: string | null;
}

export interface PayrollRunRecord {
  id: string;
  academic_session_id: string;
  pay_year: number;
  pay_month: number;
  status: PayrollRunStatus | string;
  working_days?: number;
  total_gross_paise?: number;
  total_deductions_paise?: number;
  total_net_paise?: number;
  employee_count?: number;
  created_at?: string;
}

export interface PayrollSlipRecord {
  id: string;
  payroll_run_id?: string;
  staff_id: string;
  staff_name?: string;
  employee_code?: string;
  pay_year?: number;
  pay_month?: number;
  basic_paise?: number;
  hra_paise?: number;
  da_paise?: number;
  special_allowance_paise?: number;
  gross_paise?: number;
  pf_employee_paise?: number;
  esic_employee_paise?: number;
  pt_paise?: number;
  tds_paise?: number;
  lop_days?: number;
  lop_deduction_paise?: number;
  manual_adjustment_paise?: number;
  adjustment_note?: string | null;
  total_deductions_paise?: number;
  net_paise?: number;
}

export interface PayrollAdjustmentRecord {
  id: string;
  staff_id: string;
  pay_year: number;
  pay_month: number;
  adjustment_type: string;
  amount_paise: number;
  reason: string;
  created_at?: string;
}

export interface StaffLoanRecord {
  id: string;
  staff_id: string;
  loan_type: "loan" | "advance" | string;
  principal_paise: number;
  recovered_paise?: number;
  outstanding_paise?: number;
  total_installments: number;
  reason: string;
  status: string;
  created_at?: string;
}

export interface ReimbursementRecord {
  id: string;
  staff_id: string;
  category: string;
  amount_paise: number;
  description: string;
  receipt_vault_key?: string | null;
  status: string;
  created_at?: string;
}

export interface FnfSettlementRecord {
  id: string;
  staff_id: string;
  separation_date: string;
  unpaid_salary_paise: number;
  leave_encashment_paise: number;
  gratuity_paise: number;
  bonus_arrears_paise: number;
  loan_recovery_paise: number;
  notice_recovery_paise: number;
  net_payable_paise?: number;
  status: string;
  notes?: string | null;
}

export function formatInrFromPaise(paise: number | null | undefined): string {
  const safe = typeof paise === "number" && !Number.isNaN(paise) ? paise : 0;
  const negative = safe < 0;
  const absPaise = Math.abs(safe);
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: absPaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(absPaise / 100);
  return negative ? `-${formatted}` : formatted;
}

export function parseRupeesToPaise(input: string | number): number | null {
  const raw = typeof input === "number" ? String(input) : input.trim().replace(/,/g, "");
  if (!raw || !/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise < 0) return null;
  return paise;
}

export function computeGrossAndNetPaise(components: {
  basic_paise: number;
  hra_paise?: number;
  da_paise?: number;
  special_allowance_paise?: number;
  pf_employee_paise?: number;
  esic_employee_paise?: number;
  pt_paise?: number;
  tds_paise?: number;
  lop_deduction_paise?: number;
  manual_adjustment_paise?: number;
}): { grossPaise: number; totalDeductionsPaise: number; netPaise: number } {
  const grossPaise =
    components.basic_paise +
    (components.hra_paise ?? 0) +
    (components.da_paise ?? 0) +
    (components.special_allowance_paise ?? 0);
  const totalDeductionsPaise =
    (components.pf_employee_paise ?? 0) +
    (components.esic_employee_paise ?? 0) +
    (components.pt_paise ?? 0) +
    (components.tds_paise ?? 0) +
    (components.lop_deduction_paise ?? 0);
  const netPaise = grossPaise - totalDeductionsPaise + (components.manual_adjustment_paise ?? 0);
  return { grossPaise, totalDeductionsPaise, netPaise };
}

export function computeFnfNetPayablePaise(input: {
  unpaid_salary_paise: number;
  leave_encashment_paise: number;
  gratuity_paise: number;
  bonus_arrears_paise: number;
  loan_recovery_paise: number;
  notice_recovery_paise: number;
}): { grossCreditsPaise: number; totalRecoveriesPaise: number; netPayablePaise: number } {
  const grossCreditsPaise =
    input.unpaid_salary_paise +
    input.leave_encashment_paise +
    input.gratuity_paise +
    input.bonus_arrears_paise;
  const totalRecoveriesPaise = input.loan_recovery_paise + input.notice_recovery_paise;
  return {
    grossCreditsPaise,
    totalRecoveriesPaise,
    netPayablePaise: grossCreditsPaise - totalRecoveriesPaise,
  };
}

export function computeLeaveDaysInclusive(
  startsOn: string,
  endsOn: string,
  isHalfDay = false,
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return 0;
  const start = Date.parse(`${startsOn}T00:00:00Z`);
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  if (isHalfDay && startsOn === endsOn) return 0.5;
  return Math.floor((end - start) / 86_400_000) + 1;
}

export function generateHrIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 120);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildHrCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) {
    const errObj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.message === "string" && errObj.message) ||
      (typeof errObj.error === "string" && errObj.error) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const hrApi = {
  // Overview & Self-Service
  getHrSummary: () => apiFetch<Record<string, unknown>>("/api/v1/hr/summary"),
  getSelfProfile: () => apiFetch<Record<string, unknown>>("/api/v1/hr/me"),

  // Staff Directory & HR Employee Records
  listStaff: (filters: { q?: string; status?: string; staff_category?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.q) qs.set("q", filters.q);
    if (filters.status) qs.set("status", filters.status);
    if (filters.staff_category) qs.set("staff_category", filters.staff_category);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items?: StaffMember[]; staff?: StaffMember[] } | StaffMember[]>(
      `/api/v1/staff${suffix}`,
    );
  },

  createStaff: (payload: {
    employee_code: string;
    full_name: string;
    email?: string | null;
    phone?: string | null;
    designation?: string | null;
    department?: string | null;
    staff_category: StaffCategory;
    joining_date?: string | null;
    status?: StaffStatus;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/staff", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  patchStaff: (staffId: string, payload: Partial<StaffMember>) =>
    apiFetch<Record<string, unknown>>(`/api/v1/staff/${encodeURIComponent(staffId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  listEmployeeRecords: () =>
    apiFetch<{ items?: HrEmployeeRecord[] } | HrEmployeeRecord[]>("/api/v1/hr/employees"),

  upsertEmployeeRecord: (payload: HrEmployeeRecord) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/employees", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listEmployeeEvents: (staffId?: string) => {
    const qs = staffId ? `?staff_id=${encodeURIComponent(staffId)}` : "";
    return apiFetch<{ items?: EmploymentEventRecord[] } | EmploymentEventRecord[]>(
      `/api/v1/hr/employees/events${qs}`,
    );
  },

  createEmployeeEvent: (payload: {
    staff_id: string;
    event_type: EmploymentEventType;
    effective_date: string;
    details_json?: Record<string, unknown>;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/employees/events", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listEmployeeDocuments: (staffId?: string) => {
    const qs = staffId ? `?staff_id=${encodeURIComponent(staffId)}` : "";
    return apiFetch<{ items?: EmployeeDocumentRecord[] } | EmployeeDocumentRecord[]>(
      `/api/v1/hr/employees/documents${qs}`,
    );
  },

  createEmployeeDocument: (payload: {
    staff_id: string;
    doc_type:
      | "offer_letter"
      | "contract"
      | "appointment"
      | "relieving"
      | "id_proof_meta"
      | "qualification"
      | "tax_declaration"
      | "other";
    label: string;
    storage_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/employees/documents", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Shifts & Statutory Policies
  listShifts: () => apiFetch<{ items?: WorkShiftRecord[] } | WorkShiftRecord[]>("/api/v1/hr/shifts"),

  createShift: (payload: {
    code: string;
    name: string;
    start_time: string;
    end_time: string;
    break_minutes: number;
    min_full_day_minutes: number;
    overtime_threshold_minutes: number;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/shifts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listStatutoryPolicies: () =>
    apiFetch<{ items?: StatutoryPolicyRecord[] } | StatutoryPolicyRecord[]>(
      "/api/v1/hr/statutory-policies",
    ),

  createStatutoryPolicy: (payload: {
    policy_code: string;
    effective_from: string;
    epf_wage_cap_paise: number;
    epf_employee_bps: number;
    epf_employer_bps: number;
    esic_gross_ceiling_paise: number;
    esic_employee_bps: number;
    esic_employer_bps: number;
    gratuity_min_years: number;
    gratuity_max_paise: number;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/statutory-policies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Staff Attendance & Leave
  listStaffAttendance: (filters: { date?: string; month?: string; staff_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.date) qs.set("date", filters.date);
    if (filters.month) qs.set("month", filters.month);
    if (filters.staff_id) qs.set("staff_id", filters.staff_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items?: StaffAttendanceRow[] } | StaffAttendanceRow[]>(
      `/api/v1/staff-attendance${suffix}`,
    );
  },

  markStaffAttendance: (payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>("/api/v1/staff-attendance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listLeavePolicies: (academicSessionId?: string) => {
    const qs = academicSessionId
      ? `?academic_session_id=${encodeURIComponent(academicSessionId)}`
      : "";
    return apiFetch<{ items?: LeavePolicyRecord[] } | LeavePolicyRecord[]>(
      `/api/v1/leave/policies${qs}`,
    );
  },

  createLeavePolicy: (payload: {
    academic_session_id: string;
    leave_type: LeaveType;
    name: string;
    annual_quota: number;
    max_carry_forward: number;
    is_paid: boolean;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/leave/policies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listLeaveBalances: (filters: { academic_session_id?: string; staff_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.academic_session_id) qs.set("academic_session_id", filters.academic_session_id);
    if (filters.staff_id) qs.set("staff_id", filters.staff_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items?: LeaveBalanceRecord[] } | LeaveBalanceRecord[]>(
      `/api/v1/leave/balances${suffix}`,
    );
  },

  listLeaveRequests: (filters: { academic_session_id?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.academic_session_id) qs.set("academic_session_id", filters.academic_session_id);
    if (filters.status) qs.set("status", filters.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items?: LeaveRequestRecord[] } | LeaveRequestRecord[]>(
      `/api/v1/leave/requests${suffix}`,
    );
  },

  createLeaveRequest: (payload: {
    academic_session_id: string;
    staff_id?: string;
    leave_type: LeaveType;
    starts_on: string;
    ends_on: string;
    is_half_day: boolean;
    reason: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/leave/requests", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  approveLeaveRequest: (id: string, reviewNote?: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/leave/requests/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({ review_note: reviewNote || null }),
    }),

  rejectLeaveRequest: (id: string, reviewNote?: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/leave/requests/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: JSON.stringify({ review_note: reviewNote || null }),
    }),

  cancelLeaveRequest: (id: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/leave/requests/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  encashLeave: (payload: {
    staff_id: string;
    academic_session_id: string;
    leave_type: string;
    days: number;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/leave/encash", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Payroll Structures, Runs, Slips & Accounting Handoff
  listSalaryStructures: (staffId?: string) => {
    const qs = staffId ? `?staff_id=${encodeURIComponent(staffId)}` : "";
    return apiFetch<{ items?: SalaryStructureRecord[] } | SalaryStructureRecord[]>(
      `/api/v1/payroll/structures${qs}`,
    );
  },

  createSalaryStructure: (payload: {
    staff_id: string;
    effective_from: string;
    basic_paise: number;
    hra_paise: number;
    da_paise: number;
    special_allowance_paise: number;
    pf_applicable: boolean;
    esic_applicable: boolean;
    pt_state_code: string;
    tds_monthly_paise: number;
    bank_account_last4?: string | null;
    bank_ifsc?: string | null;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/payroll/structures", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listPayrollRuns: () =>
    apiFetch<{ items?: PayrollRunRecord[] } | PayrollRunRecord[]>("/api/v1/payroll/runs"),

  generatePayrollRun: (payload: {
    academic_session_id: string;
    pay_year: number;
    pay_month: number;
    working_days?: number;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/payroll/runs/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getPayrollRunDetail: (runId: string) =>
    apiFetch<{ run?: PayrollRunRecord; slips?: PayrollSlipRecord[] } & Record<string, unknown>>(
      `/api/v1/payroll/runs/${encodeURIComponent(runId)}`,
    ),

  submitPayrollRun: (runId: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/payroll/runs/${encodeURIComponent(runId)}/submit`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  approvePayrollRun: (runId: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/payroll/runs/${encodeURIComponent(runId)}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  lockPayrollRun: (runId: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/payroll/runs/${encodeURIComponent(runId)}/lock`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  emitPayrollAccountingHandoff: (runId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/hr/payroll-runs/${encodeURIComponent(runId)}/accounting-handoff`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  patchPayrollSlip: (
    runId: string,
    slipId: string,
    payload: {
      lop_days?: number;
      manual_adjustment_paise?: number;
      adjustment_note?: string | null;
    },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/payroll/runs/${encodeURIComponent(runId)}/slips/${encodeURIComponent(slipId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),

  listMyPayslips: () =>
    apiFetch<{ items?: PayrollSlipRecord[]; slips?: PayrollSlipRecord[] } | PayrollSlipRecord[]>(
      "/api/v1/payroll/my-slips",
    ),

  // Adjustments, Loans, Reimbursements & F&F
  listAdjustments: () =>
    apiFetch<{ items?: PayrollAdjustmentRecord[] } | PayrollAdjustmentRecord[]>(
      "/api/v1/hr/adjustments",
    ),

  createAdjustment: (payload: {
    staff_id: string;
    pay_year: number;
    pay_month: number;
    adjustment_type: "bonus" | "incentive" | "overtime" | "arrear" | "revision_diff" | "deduction";
    amount_paise: number;
    reason: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/adjustments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listLoans: () =>
    apiFetch<{ items?: StaffLoanRecord[] } | StaffLoanRecord[]>("/api/v1/hr/loans"),

  createLoan: (payload: {
    staff_id: string;
    loan_type: "loan" | "advance";
    principal_paise: number;
    total_installments: number;
    reason: string;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/loans", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decideLoan: (
    loanId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<Record<string, unknown>>(`/api/v1/hr/loans/${encodeURIComponent(loanId)}/decide`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  recoverLoan: (loanId: string, payload: { amount_paise: number; idempotency_key: string }) =>
    apiFetch<Record<string, unknown>>(`/api/v1/hr/loans/${encodeURIComponent(loanId)}/recover`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listReimbursements: () =>
    apiFetch<{ items?: ReimbursementRecord[] } | ReimbursementRecord[]>(
      "/api/v1/hr/reimbursements",
    ),

  createReimbursement: (payload: {
    staff_id: string;
    category: "travel" | "medical" | "books" | "training" | "food" | "communication" | "other";
    amount_paise: number;
    description: string;
    receipt_vault_key?: string;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/reimbursements", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decideReimbursement: (
    reimbursementId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/hr/reimbursements/${encodeURIComponent(reimbursementId)}/decide`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listFnfSettlements: () =>
    apiFetch<{ items?: FnfSettlementRecord[] } | FnfSettlementRecord[]>("/api/v1/hr/fnf"),

  createFnfSettlement: (payload: {
    staff_id: string;
    separation_date: string;
    unpaid_salary_paise: number;
    leave_encashment_paise: number;
    gratuity_paise: number;
    bonus_arrears_paise: number;
    loan_recovery_paise: number;
    notice_recovery_paise: number;
    notes?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/hr/fnf", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  finalizeFnfSettlement: (fnfId: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/hr/fnf/${encodeURIComponent(fnfId)}/finalize`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
};
