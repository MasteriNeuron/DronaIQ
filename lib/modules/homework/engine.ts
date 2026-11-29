export interface HomeworkAssignmentRecord {
  id: string;
  tenant_id: string;
  academic_session_id: string;
  section_id: string;
  subject_id: string;
  assigned_by_staff_id: string;
  title: string;
  title_hi?: string | null;
  instructions: string;
  instructions_hi?: string | null;
  attachments_json: Array<{ name: string; storage_key: string; mime_type: string; size_bytes: number }>;
  assigned_on: string;
  due_at: string;
  max_marks?: number | null;
  allow_late_submission: boolean;
  status: "draft" | "published" | "closed" | "archived";
  created_at?: string;
  updated_at?: string;
}

export interface LocalizedHomework extends HomeworkAssignmentRecord {
  locale_resolved: "en" | "hi";
  localized_title: string;
  localized_instructions: string;
}

export interface HomeworkSubmissionSummaryInput {
  is_late: boolean;
  status: "submitted" | "graded" | "returned" | "resubmitted";
}

export interface CompletionSummary {
  total_students: number;
  submitted_count: number;
  late_count: number;
  graded_count: number;
  pending_count: number;
  completion_pct: number;
}

/**
 * Validates internal B2 object keys: blocks http(s) URLs, protocol schemes,
 * leading slashes, backslashes, null bytes, and `..` path traversal.
 */
export function isValidStorageKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length < 3 || trimmed.length > 500) return false;
  // Any URL scheme (https:, javascript:, data:, file:, ...), absolute or protocol-relative path is refused.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("\\")) return false;
  for (const ch of trimmed) {
    const c = ch.charCodeAt(0);
    if (c < 0x20 || c === 0x7f || ch === "\\") return false;
  }
  let decoded = trimmed;
  try {
    for (let i = 0; i < 3; i += 1) decoded = decodeURIComponent(decoded);
  } catch {
    return false;
  }
  if (decoded.includes("..") || decoded.split("/").some((seg) => seg === ".")) return false;
  return true;
}

/** Resolves `hi` title & instructions with automatic fallback to `en` when Hindi text is missing or blank. */
export function resolveLocalizedHomework(
  row: HomeworkAssignmentRecord,
  locale: "en" | "hi" = "en",
): LocalizedHomework {
  if (locale === "hi") {
    const hiTitle = row.title_hi?.trim();
    const hiInstructions = row.instructions_hi?.trim();
    return {
      ...row,
      locale_resolved: hiTitle || hiInstructions ? "hi" : "en",
      localized_title: hiTitle || row.title,
      localized_instructions: hiInstructions || row.instructions,
    };
  }
  return {
    ...row,
    locale_resolved: "en",
    localized_title: row.title,
    localized_instructions: row.instructions,
  };
}

/** Evaluates whether a submission is allowed at `submittedAt` and whether `is_late` applies. */
export function evaluateSubmissionTiming(input: {
  dueAt: string | Date;
  submittedAt: string | Date;
  allowLateSubmission: boolean;
}): { allowed: boolean; is_late: boolean; reason?: string } {
  const dueMs = typeof input.dueAt === "string" ? Date.parse(input.dueAt) : input.dueAt.getTime();
  const subMs =
    typeof input.submittedAt === "string" ? Date.parse(input.submittedAt) : input.submittedAt.getTime();

  const isLate = subMs > dueMs;
  if (isLate && !input.allowLateSubmission) {
    return {
      allowed: false,
      is_late: true,
      reason: "Late submissions are not allowed for this assignment",
    };
  }
  return { allowed: true, is_late: isLate };
}

/** Ensures `marks_awarded` is non-negative and never exceeds `max_marks` when `max_marks` is set. */
export function validateMarksAwarded(
  marksAwarded: number | null | undefined,
  maxMarks: number | null | undefined,
): { valid: true } | { valid: false; reason: string } {
  if (marksAwarded === null || marksAwarded === undefined) return { valid: true };
  if (!Number.isFinite(marksAwarded) || marksAwarded < 0) {
    return { valid: false, reason: "marks_awarded must be a non-negative number" };
  }
  if (maxMarks !== null && maxMarks !== undefined && marksAwarded > maxMarks) {
    return { valid: false, reason: `marks_awarded (${marksAwarded}) cannot exceed max_marks (${maxMarks})` };
  }
  return { valid: true };
}

/** Computes submission completion metrics and percentage for an assignment's section. */
export function computeCompletionSummary(
  enrolledCount: number,
  submissions: readonly HomeworkSubmissionSummaryInput[],
): CompletionSummary {
  const totalStudents = Math.max(0, enrolledCount);
  const submittedCount = submissions.length;
  const lateCount = submissions.filter((s) => s.is_late).length;
  const gradedCount = submissions.filter((s) => s.status === "graded").length;
  const pendingCount = Math.max(0, totalStudents - submittedCount);
  const completionPct =
    totalStudents === 0 ? 0 : Math.min(100, Math.round((submittedCount / totalStudents) * 10000) / 100);

  return {
    total_students: totalStudents,
    submitted_count: submittedCount,
    late_count: lateCount,
    graded_count: gradedCount,
    pending_count: pendingCount,
    completion_pct: completionPct,
  };
}
