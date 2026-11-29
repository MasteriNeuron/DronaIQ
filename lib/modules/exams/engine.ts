import { createHash, randomBytes } from "node:crypto";
import type { GradingBand } from "./schemas";

export type { GradingBand };

// ---------------------------------------------------------------------------
// CBSE 8-Point Default Scale
// ---------------------------------------------------------------------------

export const CBSE_8_POINT_SCALE: GradingBand[] = [
  { grade: "A1", min_pct: 91, max_pct: 100, grade_point: 10, remark: "Outstanding" },
  { grade: "A2", min_pct: 81, max_pct: 90, grade_point: 9, remark: "Excellent" },
  { grade: "B1", min_pct: 71, max_pct: 80, grade_point: 8, remark: "Very Good" },
  { grade: "B2", min_pct: 61, max_pct: 70, grade_point: 7, remark: "Good" },
  { grade: "C1", min_pct: 51, max_pct: 60, grade_point: 6, remark: "Above Average" },
  { grade: "C2", min_pct: 41, max_pct: 50, grade_point: 5, remark: "Average" },
  { grade: "D", min_pct: 33, max_pct: 40, grade_point: 4, remark: "Below Average" },
  { grade: "E", min_pct: 0, max_pct: 32, grade_point: 0, remark: "Needs Improvement" },
];

// ---------------------------------------------------------------------------
// Grading scale validation
// ---------------------------------------------------------------------------

export interface GradingScaleValidation {
  valid: boolean;
  errors: string[];
}

/**
 * Validates that grading bands are contiguous, non-overlapping, and cover the full 0-100 range.
 */
export function validateGradingScale(bands: GradingBand[]): GradingScaleValidation {
  const errors: string[] = [];

  if (bands.length === 0) {
    return { valid: false, errors: ["At least one grading band is required"] };
  }

  // Check individual bands
  for (const band of bands) {
    if (band.min_pct > band.max_pct) {
      errors.push(`Band '${band.grade}': min_pct (${band.min_pct}) exceeds max_pct (${band.max_pct})`);
    }
  }

  if (errors.length > 0) return { valid: false, errors };

  // Sort descending by min_pct (highest first)
  const sorted = [...bands].sort((a, b) => b.min_pct - a.min_pct);

  // Check coverage: must reach 100 at the top and 0 at the bottom
  const topBand = sorted[0]!;
  if (topBand.max_pct !== 100) {
    errors.push(`Top band '${topBand.grade}' must have max_pct = 100, got ${topBand.max_pct}`);
  }
  const bottomBand = sorted[sorted.length - 1]!;
  if (bottomBand.min_pct !== 0) {
    errors.push(`Bottom band '${bottomBand.grade}' must have min_pct = 0, got ${bottomBand.min_pct}`);
  }

  // Check contiguity and no overlaps — each band's min_pct should be previous band's max_pct + 1
  for (let i = 0; i < sorted.length - 1; i++) {
    const upper = sorted[i]!;
    const lower = sorted[i + 1]!;
    if (lower.max_pct !== upper.min_pct - 1) {
      errors.push(
        `Gap or overlap between '${upper.grade}' (${upper.min_pct}-${upper.max_pct}) and '${lower.grade}' (${lower.min_pct}-${lower.max_pct})`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Grade resolution
// ---------------------------------------------------------------------------

export interface ResolvedGrade {
  grade: string;
  grade_point?: number;
  remark?: string;
}

/**
 * Resolves a percentage to the matching grading band.
 * Returns null if no band matches (should not happen with a valid scale).
 */
export function resolveGrade(percentage: number, bands: GradingBand[]): ResolvedGrade | null {
  const pct = Math.round(percentage * 100) / 100;
  for (const band of bands) {
    if (pct >= band.min_pct && pct <= band.max_pct) {
      return { grade: band.grade, grade_point: band.grade_point, remark: band.remark };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Mark entry validation
// ---------------------------------------------------------------------------

export interface ScheduleInfo {
  max_theory_marks: number;
  max_internal_marks: number;
  pass_marks: number;
  is_graded_only: boolean;
}

export interface MarkEntryValidation {
  valid: boolean;
  errors: string[];
}

export function validateMarkEntry(
  entry: {
    theory_marks: number | null | undefined;
    internal_marks: number | null | undefined;
    attendance_flag: string;
  },
  schedule: ScheduleInfo,
): MarkEntryValidation {
  const errors: string[] = [];

  if (entry.attendance_flag === "absent" || entry.attendance_flag === "medical_exempt") {
    // For absent/medical_exempt, marks should be null/undefined
    return { valid: true, errors: [] };
  }

  if (schedule.is_graded_only) {
    return { valid: true, errors: [] };
  }

  const theory = entry.theory_marks ?? 0;
  const internal = entry.internal_marks ?? 0;

  if (entry.theory_marks != null && theory > schedule.max_theory_marks) {
    errors.push(
      `theory_marks (${theory}) exceeds max_theory_marks (${schedule.max_theory_marks})`,
    );
  }
  if (entry.internal_marks != null && internal > schedule.max_internal_marks) {
    errors.push(
      `internal_marks (${internal}) exceeds max_internal_marks (${schedule.max_internal_marks})`,
    );
  }

  return { valid: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Student term result computation
// ---------------------------------------------------------------------------

export interface SubjectResult {
  subject_id: string;
  theory_marks: number | null;
  internal_marks: number | null;
  total_marks: number;
  max_marks: number;
  percentage: number;
  grade: string | null;
  grade_point: number | null;
  attendance_flag: string;
  is_pass: boolean;
}

export interface StudentTermResult {
  student_id: string;
  subjects: SubjectResult[];
  total_obtained: number;
  total_max: number;
  overall_pct: number;
  overall_grade: string | null;
  cgpa: number | null;
  result_status: "pass" | "compartment" | "needs_improvement";
  compartment_subjects: string[];
}

export interface MarkRecord {
  student_id: string;
  exam_schedule_id: string;
  theory_marks: number | null;
  internal_marks: number | null;
  attendance_flag: string;
}

export interface ScheduleRecord {
  id: string;
  subject_id: string;
  max_theory_marks: number;
  max_internal_marks: number;
  pass_marks: number;
  is_graded_only: boolean;
}

export function computeStudentTermResult(params: {
  studentId: string;
  marks: MarkRecord[];
  schedules: ScheduleRecord[];
  gradingBands: GradingBand[];
}): StudentTermResult {
  const { studentId, marks, schedules, gradingBands } = params;
  const scheduleMap = new Map(schedules.map((s) => [s.id, s]));

  const subjects: SubjectResult[] = [];
  let totalObtained = 0;
  let totalMax = 0;
  let gradePointSum = 0;
  let gradePointCount = 0;
  const compartmentSubjects: string[] = [];

  for (const mark of marks) {
    const schedule = scheduleMap.get(mark.exam_schedule_id);
    if (!schedule) continue;

    const maxMarks = schedule.max_theory_marks + schedule.max_internal_marks;
    const isAbsent = mark.attendance_flag === "absent" || mark.attendance_flag === "medical_exempt";

    const theory = isAbsent ? null : (mark.theory_marks ?? 0);
    const internal = isAbsent ? null : (mark.internal_marks ?? 0);
    const totalMarks = isAbsent ? 0 : (theory ?? 0) + (internal ?? 0);

    const pct = maxMarks > 0 ? (totalMarks / maxMarks) * 100 : 0;
    const resolved = resolveGrade(pct, gradingBands);

    const isPass = isAbsent
      ? mark.attendance_flag === "medical_exempt"
      : totalMarks >= schedule.pass_marks;

    if (!isPass && !isAbsent) {
      compartmentSubjects.push(schedule.subject_id);
    }

    if (resolved?.grade_point != null) {
      gradePointSum += resolved.grade_point;
      gradePointCount += 1;
    }

    totalObtained += totalMarks;
    totalMax += maxMarks;

    subjects.push({
      subject_id: schedule.subject_id,
      theory_marks: theory,
      internal_marks: internal,
      total_marks: totalMarks,
      max_marks: maxMarks,
      percentage: Math.round(pct * 100) / 100,
      grade: resolved?.grade ?? null,
      grade_point: resolved?.grade_point ?? null,
      attendance_flag: mark.attendance_flag,
      is_pass: isPass,
    });
  }

  const overallPct = totalMax > 0 ? Math.round(((totalObtained / totalMax) * 100) * 100) / 100 : 0;
  const overallResolved = resolveGrade(overallPct, gradingBands);
  const cgpa = gradePointCount > 0 ? Math.round((gradePointSum / gradePointCount) * 100) / 100 : null;

  let resultStatus: "pass" | "compartment" | "needs_improvement";
  if (compartmentSubjects.length === 0) {
    resultStatus = "pass";
  } else if (compartmentSubjects.length <= 2) {
    resultStatus = "compartment";
  } else {
    resultStatus = "needs_improvement";
  }

  return {
    student_id: studentId,
    subjects,
    total_obtained: totalObtained,
    total_max: totalMax,
    overall_pct: overallPct,
    overall_grade: overallResolved?.grade ?? null,
    cgpa,
    result_status: resultStatus,
    compartment_subjects: compartmentSubjects,
  };
}

// ---------------------------------------------------------------------------
// Section analytics
// ---------------------------------------------------------------------------

export interface SectionAnalytics {
  total_students: number;
  average_pct: number;
  highest_pct: number;
  lowest_pct: number;
  pass_count: number;
  pass_pct: number;
  compartment_count: number;
  needs_improvement_count: number;
  subject_breakdown: SubjectBreakdown[];
}

export interface SubjectBreakdown {
  subject_id: string;
  average_pct: number;
  highest_pct: number;
  lowest_pct: number;
  pass_count: number;
  total_count: number;
}

export function computeSectionAnalytics(studentResults: StudentTermResult[]): SectionAnalytics {
  if (studentResults.length === 0) {
    return {
      total_students: 0,
      average_pct: 0,
      highest_pct: 0,
      lowest_pct: 0,
      pass_count: 0,
      pass_pct: 0,
      compartment_count: 0,
      needs_improvement_count: 0,
      subject_breakdown: [],
    };
  }

  const percentages = studentResults.map((r) => r.overall_pct);
  const totalPct = percentages.reduce((acc, p) => acc + p, 0);
  const passCount = studentResults.filter((r) => r.result_status === "pass").length;
  const compartmentCount = studentResults.filter((r) => r.result_status === "compartment").length;
  const needsImprovementCount = studentResults.filter(
    (r) => r.result_status === "needs_improvement",
  ).length;

  // Subject-level breakdown
  const subjectMap = new Map<string, { pcts: number[]; passes: number }>();
  for (const result of studentResults) {
    for (const subj of result.subjects) {
      let entry = subjectMap.get(subj.subject_id);
      if (!entry) {
        entry = { pcts: [], passes: 0 };
        subjectMap.set(subj.subject_id, entry);
      }
      entry.pcts.push(subj.percentage);
      if (subj.is_pass) entry.passes += 1;
    }
  }

  const subjectBreakdown: SubjectBreakdown[] = [];
  for (const [subjectId, entry] of subjectMap) {
    const avg = entry.pcts.reduce((a, p) => a + p, 0) / entry.pcts.length;
    subjectBreakdown.push({
      subject_id: subjectId,
      average_pct: Math.round(avg * 100) / 100,
      highest_pct: Math.max(...entry.pcts),
      lowest_pct: Math.min(...entry.pcts),
      pass_count: entry.passes,
      total_count: entry.pcts.length,
    });
  }

  return {
    total_students: studentResults.length,
    average_pct: Math.round((totalPct / studentResults.length) * 100) / 100,
    highest_pct: Math.max(...percentages),
    lowest_pct: Math.min(...percentages),
    pass_count: passCount,
    pass_pct: Math.round((passCount / studentResults.length) * 100 * 100) / 100,
    compartment_count: compartmentCount,
    needs_improvement_count: needsImprovementCount,
    subject_breakdown: subjectBreakdown,
  };
}

// ---------------------------------------------------------------------------
// Report card tamper detection
// ---------------------------------------------------------------------------

/** Recursively canonicalizes JSON values with sorted object keys for deterministic hashing. */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${entries.join(",")}}`;
}

/** Computes SHA-256 over the canonical report-card payload. */
export function computeReportCardHash(payload: Record<string, unknown>): string {
  const canonical = canonicalizeJson(payload);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/** Verifies that the stored payload_sha256 matches the recomputed canonical hash. */
export function verifyReportCardHash(
  payload: Record<string, unknown>,
  storedHash: string | null | undefined,
): boolean {
  if (!storedHash || storedHash.length !== 64) return false;
  return computeReportCardHash(payload) === storedHash;
}

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Generates a cryptographically random verification code: RC-XXXX-XXXX. */
export function generateReportCardCode(): string {
  const bytes = randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i += 1) {
    raw += CODE_ALPHABET[(bytes[i] ?? 0) % CODE_ALPHABET.length]!;
  }
  return `RC-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}
