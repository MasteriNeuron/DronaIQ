import { toCsv } from "@/lib/modules/bulk-import/csv";
import type { PayrollRunStatus } from "./schemas";

// Statutory ceilings in integer paise
export const EPF_WAGE_CAP_PAISE = 1_500_000; // ₹15,000 / month
export const ESIC_GROSS_CEILING_PAISE = 2_100_000; // ₹21,000 / month

/**
 * Returns number of calendar days in `(year, month)` where `month` is 1..12.
 */
export function daysInPayMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Prorates a monthly salary component for LOP:
 * `Math.round(monthlyPaise * (paidDays / workingDays))`.
 */
export function prorateComponentPaise(
  monthlyPaise: number,
  paidDays: number,
  workingDays: number,
): number {
  if (workingDays <= 0 || paidDays <= 0 || monthlyPaise <= 0) return 0;
  const clampedPaid = Math.min(paidDays, workingDays);
  return Math.round(monthlyPaise * (clampedPaid / workingDays));
}

/**
 * Computes EPF (12% employee + 12% employer on `min(basic + da, ₹15,000)`).
 */
export function computeEpfPaise(params: {
  pfApplicable: boolean;
  basicPaise: number;
  daPaise: number;
  wageCapPaise?: number;
}): { pf_wage_paise: number; employee_pf_paise: number; employer_pf_paise: number } {
  if (!params.pfApplicable) {
    return { pf_wage_paise: 0, employee_pf_paise: 0, employer_pf_paise: 0 };
  }
  const cap = params.wageCapPaise ?? EPF_WAGE_CAP_PAISE;
  const rawWage = Math.max(0, params.basicPaise + params.daPaise);
  const pfWage = Math.min(rawWage, cap);
  return {
    pf_wage_paise: pfWage,
    employee_pf_paise: Math.round(pfWage * 0.12),
    employer_pf_paise: Math.round(pfWage * 0.12),
  };
}

/**
 * Computes ESIC (applicable only when `esicApplicable && gross <= ₹21,000`):
 * 0.75% employee + 3.25% employer, each rounded UP to the next whole rupee per ESIC rule.
 */
export function computeEsicPaise(params: {
  esicApplicable: boolean;
  grossPaise: number;
}): { applicable: boolean; employee_esic_paise: number; employer_esic_paise: number } {
  if (!params.esicApplicable || params.grossPaise <= 0 || params.grossPaise > ESIC_GROSS_CEILING_PAISE) {
    return { applicable: false, employee_esic_paise: 0, employer_esic_paise: 0 };
  }
  const employeeEsic = Math.ceil((params.grossPaise * 75) / 1_000_000) * 100;
  const employerEsic = Math.ceil((params.grossPaise * 325) / 1_000_000) * 100;
  return {
    applicable: true,
    employee_esic_paise: employeeEsic,
    employer_esic_paise: employerEsic,
  };
}

/**
 * Computes monthly Professional Tax (PT) in integer paise by Indian state slab.
 * Supports `UP` (₹0), `MH`, `KA`, and `WB`. Other state codes default to ₹0.
 */
export function computeProfessionalTaxPaise(
  stateCode: string,
  grossPaise: number,
  payMonth: number,
): number {
  const code = stateCode.trim().toUpperCase();
  if (grossPaise <= 0) return 0;

  if (code === "UP") {
    return 0;
  }

  if (code === "MH") {
    if (grossPaise <= 750_000) return 0;
    if (grossPaise <= 1_000_000) return 17_500;
    return payMonth === 2 ? 30_000 : 20_000;
  }

  if (code === "KA") {
    return grossPaise >= 2_500_000 ? 20_000 : 0;
  }

  if (code === "WB") {
    if (grossPaise <= 1_000_000) return 0;
    if (grossPaise <= 1_500_000) return 11_000;
    if (grossPaise <= 2_500_000) return 13_000;
    if (grossPaise <= 4_000_000) return 15_000;
    return 20_000;
  }

  return 0;
}

export interface SalaryStructureInput {
  basic_paise: number;
  hra_paise: number;
  da_paise: number;
  special_allowance_paise: number;
  pf_applicable: boolean;
  esic_applicable: boolean;
  pt_state_code: string;
  tds_monthly_paise: number;
}

export interface ComputedPayrollSlip {
  working_days: number;
  paid_days: number;
  lop_days: number;
  earnings_json: {
    basic_paise: number;
    hra_paise: number;
    da_paise: number;
    special_allowance_paise: number;
    manual_earning_paise: number;
  };
  deductions_json: {
    employee_pf_paise: number;
    employer_pf_paise: number;
    employee_esic_paise: number;
    employer_esic_paise: number;
    professional_tax_paise: number;
    tds_paise: number;
    manual_deduction_paise: number;
  };
  manual_adjustment_paise: number;
  gross_paise: number;
  total_deductions_paise: number;
  net_pay_paise: number;
}

/**
 * Computes a complete integer-paise salary slip with LOP proration, EPF, ESIC, PT, TDS,
 * and optional manual adjustment.
 */
export function computePayrollSlip(params: {
  structure: SalaryStructureInput;
  workingDays: number;
  lopDays: number;
  payMonth: number;
  manualAdjustmentPaise?: number;
}): ComputedPayrollSlip {
  const workingDays = Math.max(1, params.workingDays);
  const lopDays = Math.min(workingDays, Math.max(0, params.lopDays));
  const paidDays = Math.max(0, Math.round((workingDays - lopDays) * 10) / 10);
  const adjustment = Math.round(params.manualAdjustmentPaise ?? 0);

  const basic = prorateComponentPaise(params.structure.basic_paise, paidDays, workingDays);
  const hra = prorateComponentPaise(params.structure.hra_paise, paidDays, workingDays);
  const da = prorateComponentPaise(params.structure.da_paise, paidDays, workingDays);
  const special = prorateComponentPaise(
    params.structure.special_allowance_paise,
    paidDays,
    workingDays,
  );
  const manualEarning = adjustment > 0 ? adjustment : 0;
  const manualDeduction = adjustment < 0 ? Math.abs(adjustment) : 0;

  const gross = basic + hra + da + special + manualEarning;
  const epf = computeEpfPaise({
    pfApplicable: params.structure.pf_applicable,
    basicPaise: basic,
    daPaise: da,
  });
  const esic = computeEsicPaise({
    esicApplicable: params.structure.esic_applicable,
    grossPaise: gross,
  });
  const pt = computeProfessionalTaxPaise(params.structure.pt_state_code, gross, params.payMonth);
  const tds = Math.max(0, Math.round(params.structure.tds_monthly_paise));

  const totalDeductions =
    epf.employee_pf_paise + esic.employee_esic_paise + pt + tds + manualDeduction;
  const netPay = Math.max(0, gross - totalDeductions);

  return {
    working_days: workingDays,
    paid_days: paidDays,
    lop_days: lopDays,
    earnings_json: {
      basic_paise: basic,
      hra_paise: hra,
      da_paise: da,
      special_allowance_paise: special,
      manual_earning_paise: manualEarning,
    },
    deductions_json: {
      employee_pf_paise: epf.employee_pf_paise,
      employer_pf_paise: epf.employer_pf_paise,
      employee_esic_paise: esic.employee_esic_paise,
      employer_esic_paise: esic.employer_esic_paise,
      professional_tax_paise: pt,
      tds_paise: tds,
      manual_deduction_paise: manualDeduction,
    },
    manual_adjustment_paise: adjustment,
    gross_paise: gross,
    total_deductions_paise: totalDeductions,
    net_pay_paise: netPay,
  };
}

// ---------------------------------------------------------------------------
// Maker-checker payroll run state guards
// ---------------------------------------------------------------------------

export function canEditPayrollSlip(status: PayrollRunStatus | string): boolean {
  return status === "draft" || status === "pending_approval";
}

export function canExportPayrollBankCsv(status: PayrollRunStatus | string): boolean {
  return status === "approved" || status === "locked";
}

export function canTransitionPayrollRun(
  from: PayrollRunStatus | string,
  action: "submit" | "approve" | "lock",
  actorRole: string,
): { ok: true; nextStatus: PayrollRunStatus } | { ok: false; statusCode: 403 | 409; reason: string } {
  if (action === "submit") {
    if (from !== "draft") {
      return { ok: false, statusCode: 409, reason: `Run must be 'draft' to submit (current: '${from}')` };
    }
    return { ok: true, nextStatus: "pending_approval" };
  }

  if (actorRole !== "principal" && actorRole !== "super_admin") {
    return {
      ok: false,
      statusCode: 403,
      reason: `Only principal or super_admin may ${action} a payroll run`,
    };
  }

  if (action === "approve") {
    if (from !== "pending_approval") {
      return {
        ok: false,
        statusCode: 409,
        reason: `Run must be 'pending_approval' before approval (current: '${from}')`,
      };
    }
    return { ok: true, nextStatus: "approved" };
  }

  if (action === "lock") {
    if (from !== "approved") {
      return {
        ok: false,
        statusCode: 409,
        reason: `Run must be 'approved' before locking (current: '${from}')`,
      };
    }
    return { ok: true, nextStatus: "locked" };
  }

  return { ok: false, statusCode: 409, reason: "Unsupported payroll run transition" };
}

// ---------------------------------------------------------------------------
// Formula-defused NEFT CSV export
// ---------------------------------------------------------------------------

export interface PayrollBankCsvRow {
  employee_code: string;
  full_name: string;
  bank_ifsc: string | null;
  bank_account_last4: string | null;
  net_pay_paise: number;
  pay_period: string;
  reference_no: string;
}

/**
 * Generates an inert, formula-defused NEFT bank transfer CSV for an approved/locked run.
 */
export function exportPayrollBankCsv(rows: readonly PayrollBankCsvRow[]): string {
  const headers = [
    "employee_code",
    "staff_name",
    "bank_ifsc",
    "bank_account_last4",
    "net_pay_rupees",
    "pay_period",
    "reference_no",
  ];

  const data = rows.map((r) => [
    r.employee_code,
    r.full_name,
    r.bank_ifsc ?? "",
    r.bank_account_last4 ? `XXXX${r.bank_account_last4}` : "",
    (r.net_pay_paise / 100).toFixed(2),
    r.pay_period,
    r.reference_no,
  ]);

  return toCsv(headers, data);
}
