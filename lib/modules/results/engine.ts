import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ComponentWeight, PolicyGradingBand, ResultStatus, RoundingMode } from "./schemas";

/** Recursively canonicalizes JSON with sorted keys for deterministic SHA-256 hashing. */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalizeJson(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(",")}}`;
}

/**
 * Mirrors PostgreSQL `jsonb::text` formatting so Module 10 can verify digests emitted by
 * Module 9's `encode(sha256(convert_to(v_payload::text, 'utf8')), 'hex')`:
 * - Object keys sorted by (UTF-8 byte length, then lexicographical UTF-8 order).
 * - Separators are `": "` and `", "`.
 */
export function postgresJsonbText(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => postgresJsonbText(v)).join(", ")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort((a, b) => {
      const ba = Buffer.from(a, "utf8");
      const bb = Buffer.from(b, "utf8");
      if (ba.length !== bb.length) return ba.length - bb.length;
      return ba.compare(bb);
    });
  return `{${keys.map((k) => `${JSON.stringify(k)}: ${postgresJsonbText(obj[k])}`).join(", ")}}`;
}

export function sha256Hex(value: unknown): string {
  const payload = typeof value === "string" ? value : canonicalizeJson(value);
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/** Constant-time verification of two 64-char SHA-256 hex digests. */
export function verifyDigestConstantTime(expectedHex: string, actualHex: string | null | undefined): boolean {
  if (!actualHex || !/^[0-9a-f]{64}$/i.test(expectedHex) || !/^[0-9a-f]{64}$/i.test(actualHex)) return false;
  const a = Buffer.from(expectedHex.toLowerCase(), "hex");
  const b = Buffer.from(actualHex.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Deterministic rounding supporting half_up, half_even (banker's), floor, and ceil. */
export function applyRounding(value: number, mode: RoundingMode, precision: number): number {
  const factor = 10 ** precision;
  const scaled = value * factor;
  const eps = 1e-9;

  let rounded: number;
  switch (mode) {
    case "floor":
      rounded = Math.floor(scaled + eps);
      break;
    case "ceil":
      rounded = Math.ceil(scaled - eps);
      break;
    case "half_even": {
      const f = Math.floor(scaled);
      const diff = scaled - f;
      if (Math.abs(diff - 0.5) <= eps) {
        rounded = f % 2 === 0 ? f : f + 1;
      } else {
        rounded = Math.round(scaled);
      }
      break;
    }
    case "half_up":
    default:
      rounded = Math.floor(scaled + 0.5 + eps);
      break;
  }
  return rounded / factor;
}

/** Validates decimal-capable grading bands for coverage of 0..100 without overlaps or gaps. */
export function validatePolicyGradingBands(bands: PolicyGradingBand[]): { valid: boolean; errors: string[] } {
  if (bands.length === 0) return { valid: false, errors: ["At least one grading band is required"] };
  const errors: string[] = [];
  for (const b of bands) {
    if (b.min_pct > b.max_pct) errors.push(`Band ${b.grade}: min_pct exceeds max_pct`);
  }
  if (errors.length > 0) return { valid: false, errors };

  const sorted = [...bands].sort((a, b) => a.min_pct - b.min_pct);
  if (sorted[0]!.min_pct !== 0) errors.push(`Lowest band must start at 0, got ${sorted[0]!.min_pct}`);
  if (sorted[sorted.length - 1]!.max_pct !== 100) errors.push(`Highest band must end at 100, got ${sorted[sorted.length - 1]!.max_pct}`);

  for (let i = 0; i < sorted.length - 1; i++) {
    const low = sorted[i]!;
    const high = sorted[i + 1]!;
    const gap = high.min_pct - low.max_pct;
    // Allow contiguous boundaries: exact touch (gap === 0, half-open) OR integer/0.01/0.1 step
    if (gap < -1e-9) {
      errors.push(`Overlap between ${low.grade} (${low.min_pct}-${low.max_pct}) and ${high.grade} (${high.min_pct}-${high.max_pct})`);
    } else if (gap > 1 + 1e-9) {
      errors.push(`Gap between ${low.grade} (${low.min_pct}-${low.max_pct}) and ${high.grade} (${high.min_pct}-${high.max_pct})`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateComponentWeights(weights: ComponentWeight[]): { valid: boolean; errors: string[] } {
  if (weights.length === 0) return { valid: true, errors: [] };
  const sum = weights.reduce((acc, w) => acc + w.weight_pct, 0);
  if (Math.abs(sum - 100) > 0.01) {
    return { valid: false, errors: [`Component weights must sum to 100%, got ${sum}`] };
  }
  return { valid: true, errors: [] };
}

export function resolvePolicyGrade(pct: number, bands: PolicyGradingBand[]): PolicyGradingBand | null {
  const sorted = [...bands].sort((a, b) => b.min_pct - a.min_pct);
  for (const b of sorted) {
    if (pct >= b.min_pct && pct <= b.max_pct) return b;
  }
  // Handle decimal gaps between integer bands (e.g. 90.4 between 90 and 91) by flooring to lower band boundary
  for (const b of sorted) {
    if (pct >= b.min_pct) return b;
  }
  return null;
}

export interface ResultPolicyConfig {
  id: string;
  policy_code: string;
  version_number: number;
  grading_bands_json: PolicyGradingBand[];
  component_weights_json: ComponentWeight[];
  rounding_mode: RoundingMode;
  precision_digits: number;
  pass_percentage: number | null;
  subject_min_pass_pct: number | null;
  max_compartment_subjects: number;
  require_attendance_min_pct: number | null;
  exclude_exempt_from_total: boolean;
}

export interface SubjectMarkInput {
  subject_id: string;
  exam_schedule_id: string;
  max_theory_marks: number;
  max_internal_marks: number;
  schedule_pass_marks: number | null;
  is_graded_only: boolean;
  /** null means missing / unentered — NEVER silently converted to zero! */
  theory_marks: number | null;
  internal_marks: number | null;
  attendance_flag: "present" | "absent" | "medical_exempt" | "withheld";
  /** Optional raw component scores if component_weights_json is configured */
  components?: Record<string, number | null>;
}

export interface ComputedSubjectResult {
  subject_id: string;
  exam_schedule_id: string;
  theory_marks: number | null;
  internal_marks: number | null;
  total_marks: number | null;
  max_marks: number;
  percentage: number | null;
  grade: string | null;
  grade_point: number | null;
  description: string | null;
  attendance_flag: string;
  status: "pass" | "fail" | "absent" | "exempt" | "withheld" | "incomplete" | "graded_only";
}

export interface AttendanceSummaryInput {
  total_days: number;
  present_days: number;
  percentage: number;
}

export interface ComputedStudentResult {
  student_id: string;
  subjects: ComputedSubjectResult[];
  total_obtained: number | null;
  total_max: number;
  overall_pct: number | null;
  overall_grade: string | null;
  gpa: number | null;
  result_status: ResultStatus;
  eligibility_status: "eligible" | "ineligible" | "not_evaluated";
  missing_subjects: string[];
  compartment_subjects: string[];
  calculation_sha256: string;
}

/**
 * Deterministic, reproducible result calculation engine.
 * - Never silently converts missing marks (`null`) to `0` — emits `incomplete` status.
 * - Respects `withheld`, `absent`, and `medical_exempt` explicitly.
 * - Applies configurable rounding, precision, component weights, grading bands,
 *   pass percentage, compartment threshold, and attendance eligibility rules.
 */
export function computeCanonicalResult(params: {
  studentId: string;
  inputs: SubjectMarkInput[];
  policy: ResultPolicyConfig;
  attendance?: AttendanceSummaryInput | null;
}): ComputedStudentResult {
  const { studentId, inputs, policy, attendance } = params;
  const subjects: ComputedSubjectResult[] = [];
  const missingSubjects: string[] = [];
  const failedSubjects: string[] = [];
  let hasWithheld = false;

  let totalObtained = 0;
  let totalMax = 0;
  let gpSum = 0;
  let gpCount = 0;

  for (const inp of inputs) {
    const maxMarks = inp.max_theory_marks + inp.max_internal_marks;

    if (inp.attendance_flag === "withheld") {
      hasWithheld = true;
      subjects.push({
        subject_id: inp.subject_id,
        exam_schedule_id: inp.exam_schedule_id,
        theory_marks: null,
        internal_marks: null,
        total_marks: null,
        max_marks: maxMarks,
        percentage: null,
        grade: null,
        grade_point: null,
        description: null,
        attendance_flag: inp.attendance_flag,
        status: "withheld",
      });
      continue;
    }

    if (inp.attendance_flag === "medical_exempt") {
      if (!policy.exclude_exempt_from_total) totalMax += maxMarks;
      subjects.push({
        subject_id: inp.subject_id,
        exam_schedule_id: inp.exam_schedule_id,
        theory_marks: null,
        internal_marks: null,
        total_marks: null,
        max_marks: maxMarks,
        percentage: null,
        grade: null,
        grade_point: null,
        description: "Exempt",
        attendance_flag: inp.attendance_flag,
        status: "exempt",
      });
      continue;
    }

    if (inp.attendance_flag === "absent") {
      failedSubjects.push(inp.subject_id);
      totalMax += maxMarks;
      subjects.push({
        subject_id: inp.subject_id,
        exam_schedule_id: inp.exam_schedule_id,
        theory_marks: null,
        internal_marks: null,
        total_marks: 0,
        max_marks: maxMarks,
        percentage: 0,
        grade: resolvePolicyGrade(0, policy.grading_bands_json)?.grade ?? null,
        grade_point: resolvePolicyGrade(0, policy.grading_bands_json)?.grade_point ?? null,
        description: "Absent",
        attendance_flag: inp.attendance_flag,
        status: "absent",
      });
      continue;
    }

    if (inp.is_graded_only) {
      subjects.push({
        subject_id: inp.subject_id,
        exam_schedule_id: inp.exam_schedule_id,
        theory_marks: inp.theory_marks,
        internal_marks: inp.internal_marks,
        total_marks: null,
        max_marks: maxMarks,
        percentage: null,
        grade: null,
        grade_point: null,
        description: "Graded only",
        attendance_flag: inp.attendance_flag,
        status: "graded_only",
      });
      continue;
    }

    // Missing marks are NEVER converted to 0.
    const needsTheory = inp.max_theory_marks > 0;
    const needsInternal = inp.max_internal_marks > 0;
    const missingTheory = needsTheory && inp.theory_marks === null;
    const missingInternal = needsInternal && inp.internal_marks === null;

    if (missingTheory || missingInternal) {
      missingSubjects.push(inp.subject_id);
      subjects.push({
        subject_id: inp.subject_id,
        exam_schedule_id: inp.exam_schedule_id,
        theory_marks: inp.theory_marks,
        internal_marks: inp.internal_marks,
        total_marks: null,
        max_marks: maxMarks,
        percentage: null,
        grade: null,
        grade_point: null,
        description: null,
        attendance_flag: inp.attendance_flag,
        status: "incomplete",
      });
      continue;
    }

    // Component-weighted normalization when policy defines component_weights_json and input provides them
    let obtained: number;
    let effectivePct: number;
    if (policy.component_weights_json.length > 0 && inp.components) {
      let weighted = 0;
      let missingComp = false;
      for (const cw of policy.component_weights_json) {
        const val = inp.components[cw.key];
        if (val === undefined || val === null) {
          missingComp = true;
          break;
        }
        weighted += val * (cw.weight_pct / 100);
      }
      if (missingComp) {
        missingSubjects.push(inp.subject_id);
        subjects.push({
          subject_id: inp.subject_id,
          exam_schedule_id: inp.exam_schedule_id,
          theory_marks: inp.theory_marks,
          internal_marks: inp.internal_marks,
          total_marks: null,
          max_marks: maxMarks,
          percentage: null,
          grade: null,
          grade_point: null,
          description: null,
          attendance_flag: inp.attendance_flag,
          status: "incomplete",
        });
        continue;
      }
      obtained = applyRounding(weighted, policy.rounding_mode, policy.precision_digits);
      effectivePct = maxMarks > 0 ? applyRounding((obtained / maxMarks) * 100, policy.rounding_mode, policy.precision_digits) : 0;
    } else {
      obtained = applyRounding((inp.theory_marks ?? 0) + (inp.internal_marks ?? 0), policy.rounding_mode, policy.precision_digits);
      effectivePct = maxMarks > 0 ? applyRounding((obtained / maxMarks) * 100, policy.rounding_mode, policy.precision_digits) : 0;
    }

    const band = resolvePolicyGrade(effectivePct, policy.grading_bands_json);
    if (band?.grade_point != null) {
      gpSum += band.grade_point;
      gpCount += 1;
    }

    // Pass/fail strictly from configured policy or explicit schedule pass_marks (no hardcoded universal threshold)
    let passed = true;
    if (policy.subject_min_pass_pct !== null) {
      passed = effectivePct >= policy.subject_min_pass_pct;
    } else if (inp.schedule_pass_marks !== null) {
      passed = obtained >= inp.schedule_pass_marks;
    }
    if (!passed) failedSubjects.push(inp.subject_id);

    totalObtained += obtained;
    totalMax += maxMarks;

    subjects.push({
      subject_id: inp.subject_id,
      exam_schedule_id: inp.exam_schedule_id,
      theory_marks: inp.theory_marks,
      internal_marks: inp.internal_marks,
      total_marks: obtained,
      max_marks: maxMarks,
      percentage: effectivePct,
      grade: band?.grade ?? null,
      grade_point: band?.grade_point ?? null,
      description: band?.description ?? null,
      attendance_flag: inp.attendance_flag,
      status: passed ? "pass" : "fail",
    });
  }

  let eligibilityStatus: "eligible" | "ineligible" | "not_evaluated" = "not_evaluated";
  if (policy.require_attendance_min_pct !== null && attendance) {
    eligibilityStatus = attendance.percentage >= policy.require_attendance_min_pct ? "eligible" : "ineligible";
  }

  const allExempt = subjects.length > 0 && subjects.every((s) => s.status === "exempt");
  const isIncomplete = missingSubjects.length > 0;

  const overallPct =
    !isIncomplete && !hasWithheld && totalMax > 0
      ? applyRounding((totalObtained / totalMax) * 100, policy.rounding_mode, policy.precision_digits)
      : null;

  const overallBand = overallPct !== null ? resolvePolicyGrade(overallPct, policy.grading_bands_json) : null;
  const gpa =
    !isIncomplete && !hasWithheld && gpCount > 0
      ? applyRounding(gpSum / gpCount, policy.rounding_mode, policy.precision_digits)
      : null;

  let resultStatus: ResultStatus;
  if (hasWithheld) {
    resultStatus = "withheld";
  } else if (isIncomplete) {
    resultStatus = "incomplete";
  } else if (allExempt) {
    resultStatus = "exempt";
  } else if (failedSubjects.length === 0) {
    const overallOk = policy.pass_percentage === null || overallPct === null || overallPct >= policy.pass_percentage;
    resultStatus = overallOk && eligibilityStatus !== "ineligible" ? "pass" : "needs_improvement";
  } else if (policy.max_compartment_subjects > 0 && failedSubjects.length <= policy.max_compartment_subjects) {
    resultStatus = "compartment";
  } else {
    resultStatus = "fail";
  }

  const calculationSha256 = sha256Hex({
    student_id: studentId,
    policy_id: policy.id,
    policy_version: policy.version_number,
    inputs,
    attendance: attendance ?? null,
    subjects,
    total_obtained: isIncomplete || hasWithheld ? null : applyRounding(totalObtained, policy.rounding_mode, policy.precision_digits),
    total_max: totalMax,
    overall_pct: overallPct,
    result_status: resultStatus,
  });

  return {
    student_id: studentId,
    subjects,
    total_obtained: isIncomplete || hasWithheld ? null : applyRounding(totalObtained, policy.rounding_mode, policy.precision_digits),
    total_max: totalMax,
    overall_pct: overallPct,
    overall_grade: overallBand?.grade ?? null,
    gpa,
    result_status: resultStatus,
    eligibility_status: eligibilityStatus,
    missing_subjects: missingSubjects,
    compartment_subjects: failedSubjects,
    calculation_sha256: calculationSha256,
  };
}

export interface ApprovedModerationInput {
  id: string;
  student_id: string | null;
  subject_id: string | null;
  scope: "class" | "subject" | "student";
  proposal_type: "grace_marks" | "scaling" | "remark_override" | "status_override" | "withhold";
  proposed_delta: number | null;
  proposed_value: string | null;
}

/**
 * Applies approved moderation proposals deterministically onto a copy of subject inputs
 * without ever mutating canonical Module 9 marks or handoff payloads.
 * - `grace_marks`: adds delta to `theory_marks` (or `internal_marks` if theory max is 0), clamped to [0, max].
 * - `scaling`: scales `theory_marks` (if present) by delta percentage points clamped to [0, max].
 * - `withhold`: sets `attendance_flag = 'withheld'` so the engine emits status `'withheld'`.
 * - `remark_override` / `status_override`: returned as overrides to record alongside the result snapshot.
 */
export function applyApprovedModerations(
  studentId: string,
  inputs: SubjectMarkInput[],
  moderations: ApprovedModerationInput[],
): {
  adjustedInputs: SubjectMarkInput[];
  appliedIds: string[];
  remarkOverride: string | null;
  statusOverride: ResultStatus | null;
} {
  const adjustedInputs = inputs.map((i) => ({ ...i }));
  const appliedIds: string[] = [];
  let remarkOverride: string | null = null;
  let statusOverride: ResultStatus | null = null;

  for (const mod of moderations) {
    const matchesStudent =
      mod.scope === "class" ||
      mod.scope === "subject" ||
      mod.student_id === null ||
      mod.student_id === studentId;
    if (!matchesStudent) continue;

    if (mod.proposal_type === "remark_override" && mod.proposed_value) {
      remarkOverride = mod.proposed_value;
      appliedIds.push(mod.id);
      continue;
    }
    if (
      mod.proposal_type === "status_override" &&
      mod.proposed_value &&
      ["pass", "fail", "compartment", "incomplete", "withheld", "exempt", "needs_improvement"].includes(mod.proposed_value)
    ) {
      statusOverride = mod.proposed_value as ResultStatus;
      appliedIds.push(mod.id);
      continue;
    }

    let touched = false;
    for (const inp of adjustedInputs) {
      if (mod.subject_id && inp.subject_id !== mod.subject_id) continue;
      if (mod.proposal_type === "withhold") {
        inp.attendance_flag = "withheld";
        touched = true;
      } else if (mod.proposal_type === "grace_marks" && mod.proposed_delta !== null && inp.attendance_flag === "present") {
        if (inp.max_theory_marks > 0 && inp.theory_marks !== null) {
          inp.theory_marks = Math.min(inp.max_theory_marks, Math.max(0, inp.theory_marks + mod.proposed_delta));
          touched = true;
        } else if (inp.max_internal_marks > 0 && inp.internal_marks !== null) {
          inp.internal_marks = Math.min(inp.max_internal_marks, Math.max(0, inp.internal_marks + mod.proposed_delta));
          touched = true;
        }
      } else if (mod.proposal_type === "scaling" && mod.proposed_delta !== null && inp.attendance_flag === "present") {
        const factor = 1 + mod.proposed_delta / 100;
        if (inp.max_theory_marks > 0 && inp.theory_marks !== null) {
          inp.theory_marks = Math.min(inp.max_theory_marks, Math.max(0, inp.theory_marks * factor));
          touched = true;
        }
        if (inp.max_internal_marks > 0 && inp.internal_marks !== null) {
          inp.internal_marks = Math.min(inp.max_internal_marks, Math.max(0, inp.internal_marks * factor));
          touched = true;
        }
      }
    }
    if (touched) appliedIds.push(mod.id);
  }

  return { adjustedInputs, appliedIds, remarkOverride, statusOverride };
}

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export function generateReportCardVersionCode(): string {
  const bytes = randomBytes(10);
  let raw = "";
  for (let i = 0; i < 10; i++) raw += CODE_ALPHABET[(bytes[i] ?? 0) % CODE_ALPHABET.length]!;
  return `RCV-${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
}
