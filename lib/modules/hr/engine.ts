export interface StatutoryPolicyConfig {
  epf_wage_cap_paise: number;
  epf_employee_bps: number;
  epf_employer_bps: number;
  esic_gross_ceiling_paise: number;
  esic_employee_bps: number;
  esic_employer_bps: number;
  gratuity_min_years: number;
  gratuity_max_paise: number;
}

/** Deterministic EPF & ESIC computation driven by a versioned statutory policy (no hardcoded changing rates). */
export function computeStatutoryDeductions(params: {
  policy: StatutoryPolicyConfig;
  basicPaise: number;
  daPaise: number;
  grossPaise: number;
  pfApplicable: boolean;
  esicApplicable: boolean;
}): {
  pf_wage_paise: number;
  employee_pf_paise: number;
  employer_pf_paise: number;
  employee_esic_paise: number;
  employer_esic_paise: number;
} {
  const { policy } = params;
  let pfWage = 0;
  let empPf = 0;
  let erPf = 0;
  if (params.pfApplicable) {
    pfWage = Math.min(Math.max(0, params.basicPaise + params.daPaise), policy.epf_wage_cap_paise);
    empPf = Math.round((pfWage * policy.epf_employee_bps) / 10_000);
    erPf = Math.round((pfWage * policy.epf_employer_bps) / 10_000);
  }

  let empEsic = 0;
  let erEsic = 0;
  if (params.esicApplicable && params.grossPaise > 0 && params.grossPaise <= policy.esic_gross_ceiling_paise) {
    // ESIC rounds up to the next whole rupee (100 paise)
    empEsic = Math.ceil((params.grossPaise * policy.esic_employee_bps) / 1_000_000) * 100;
    erEsic = Math.ceil((params.grossPaise * policy.esic_employer_bps) / 1_000_000) * 100;
  }

  return {
    pf_wage_paise: pfWage,
    employee_pf_paise: empPf,
    employer_pf_paise: erPf,
    employee_esic_paise: empEsic,
    employer_esic_paise: erEsic,
  };
}

/**
 * Indian Payment of Gratuity Act formula:
 *   (last_drawn_basic_plus_da * 15 * completed_years_of_service) / 26
 * Eligible only when completedYears >= policy.gratuity_min_years; capped at policy.gratuity_max_paise.
 */
export function computeGratuityPaise(params: {
  monthlyBasicPlusDaPaise: number;
  completedYears: number;
  policy: Pick<StatutoryPolicyConfig, "gratuity_min_years" | "gratuity_max_paise">;
}): number {
  if (params.monthlyBasicPlusDaPaise <= 0 || params.completedYears < params.policy.gratuity_min_years) {
    return 0;
  }
  const raw = Math.floor((params.monthlyBasicPlusDaPaise * 15 * params.completedYears) / 26);
  return Math.min(raw, params.policy.gratuity_max_paise);
}

/** Working-hours & overtime calculation from worked minutes and shift rules. */
export function computeShiftAttendance(params: {
  workedMinutes: number;
  breakMinutes: number;
  minFullDayMinutes: number;
  overtimeThresholdMinutes: number;
}): { net_minutes: number; is_full_day: boolean; overtime_minutes: number } {
  const net = Math.max(0, params.workedMinutes - Math.max(0, params.breakMinutes));
  return {
    net_minutes: net,
    is_full_day: net >= params.minFullDayMinutes,
    overtime_minutes: Math.max(0, net - params.overtimeThresholdMinutes),
  };
}

/** Computes Full-and-Final net settlement payable in integer paise. */
export function computeFnfNetPayable(input: {
  unpaid_salary_paise: number;
  leave_encashment_paise: number;
  gratuity_paise: number;
  bonus_arrears_paise: number;
  loan_recovery_paise: number;
  notice_recovery_paise: number;
}): number {
  return (
    input.unpaid_salary_paise +
    input.leave_encashment_paise +
    input.gratuity_paise +
    input.bonus_arrears_paise -
    input.loan_recovery_paise -
    input.notice_recovery_paise
  );
}
