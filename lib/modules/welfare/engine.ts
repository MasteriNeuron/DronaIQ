import type {
  DisciplineSeverity,
  DisciplineStatus,
  InfirmaryOutcome,
  ScholarshipStatus,
} from "./schemas";

// ---------------------------------------------------------------------------
// BMI Calculator
// ---------------------------------------------------------------------------

export interface BmiResult {
  bmi: number;
  category: "underweight" | "normal" | "overweight" | "obese";
}

/**
 * Computes BMI from height in cm and weight in kg (`weight / (height_m^2)`), rounded to 1 decimal.
 */
export function calculateBmi(
  heightCm: number | null | undefined,
  weightKg: number | null | undefined,
): BmiResult | null {
  if (!heightCm || !weightKg || heightCm <= 0 || weightKg <= 0) {
    return null;
  }
  const heightM = heightCm / 100;
  const raw = weightKg / (heightM * heightM);
  const bmi = Math.round(raw * 10) / 10;

  let category: BmiResult["category"];
  if (bmi < 18.5) category = "underweight";
  else if (bmi < 25) category = "normal";
  else if (bmi < 30) category = "overweight";
  else category = "obese";

  return { bmi, category };
}

// ---------------------------------------------------------------------------
// Infirmary fever / escalation triage
// ---------------------------------------------------------------------------

export interface InfirmaryTriageResult {
  needs_immediate_parent_alert: boolean;
  reasons: string[];
}

export const FEVER_ALERT_TEMP_C = 38.0;

/**
 * Evaluates an infirmary visit for fever (`>= 38.0°C`) or hospital/home escalation.
 */
export function evaluateInfirmaryTriage(params: {
  temperatureC: number | null | undefined;
  outcome: InfirmaryOutcome;
}): InfirmaryTriageResult {
  const reasons: string[] = [];

  if (params.temperatureC != null && params.temperatureC >= FEVER_ALERT_TEMP_C) {
    reasons.push(`High temperature recorded (${params.temperatureC}°C >= ${FEVER_ALERT_TEMP_C}°C)`);
  }
  if (params.outcome === "referred_to_hospital") {
    reasons.push("Student referred to hospital");
  } else if (params.outcome === "sent_home_with_guardian") {
    reasons.push("Student sent home with guardian");
  }

  return {
    needs_immediate_parent_alert: reasons.length > 0,
    reasons,
  };
}

// ---------------------------------------------------------------------------
// Discipline status & principal review guard
// ---------------------------------------------------------------------------

export function initialDisciplineStatus(severity: DisciplineSeverity): DisciplineStatus {
  return severity === "serious" ? "under_principal_review" : "logged";
}

/**
 * Enforces human-in-the-loop discipline review:
 * - Only `principal` or `super_admin` may review/resolve/dismiss discipline records
 *   (especially mandatory for `serious` incidents).
 * - Already-closed (`resolved` or `dismissed`) records cannot be re-transitioned.
 */
export function validateDisciplineReview(params: {
  currentStatus: DisciplineStatus | string;
  nextStatus: "under_principal_review" | "resolved" | "dismissed";
  severity: DisciplineSeverity | string;
  actorRole: string;
}): { ok: true } | { ok: false; statusCode: 403 | 409; reason: string } {
  if (params.actorRole !== "principal" && params.actorRole !== "super_admin") {
    return {
      ok: false,
      statusCode: 403,
      reason: "Only principal or super_admin may review or resolve student discipline records",
    };
  }
  if (params.currentStatus === "resolved" || params.currentStatus === "dismissed") {
    return {
      ok: false,
      statusCode: 409,
      reason: `Discipline record is already '${params.currentStatus}'`,
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Scholarship approval guard
// ---------------------------------------------------------------------------

export function validateScholarshipDecision(params: {
  currentStatus: ScholarshipStatus | string;
  decision: "approve" | "reject" | "revoke";
  actorRole: string;
  decisionNote?: string | null;
}): { ok: true; nextStatus: ScholarshipStatus } | { ok: false; statusCode: 403 | 409 | 422; reason: string } {
  if (params.actorRole !== "principal" && params.actorRole !== "super_admin") {
    return {
      ok: false,
      statusCode: 403,
      reason: "Only principal or super_admin may approve, reject, or revoke scholarships",
    };
  }

  if (params.decision === "approve" || params.decision === "reject") {
    if (params.currentStatus !== "applied") {
      return {
        ok: false,
        statusCode: 409,
        reason: `Scholarship must be in 'applied' status to ${params.decision} (current: '${params.currentStatus}')`,
      };
    }
    return {
      ok: true,
      nextStatus: params.decision === "approve" ? "approved" : "rejected",
    };
  }

  if (params.decision === "revoke") {
    if (params.currentStatus !== "approved") {
      return {
        ok: false,
        statusCode: 409,
        reason: `Only 'approved' scholarships can be revoked (current: '${params.currentStatus}')`,
      };
    }
    if (!params.decisionNote || params.decisionNote.trim().length < 3) {
      return {
        ok: false,
        statusCode: 422,
        reason: "decision_note is required when revoking an approved scholarship",
      };
    }
    return { ok: true, nextStatus: "revoked" };
  }

  return { ok: false, statusCode: 409, reason: "Unsupported scholarship decision" };
}
