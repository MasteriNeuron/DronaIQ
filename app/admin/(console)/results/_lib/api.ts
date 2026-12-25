export type RoundingMode = "half_up" | "half_even" | "floor" | "ceil";

export type ResultStatus =
  | "pass"
  | "fail"
  | "compartment"
  | "incomplete"
  | "withheld"
  | "exempt"
  | "needs_improvement";

export type BatchStatus =
  | "draft"
  | "processing"
  | "in_review"
  | "moderation_requested"
  | "approved"
  | "published"
  | "superseded"
  | "rejected"
  | "cancelled";

export interface PolicyGradingBand {
  grade: string;
  min_pct: number;
  max_pct: number;
  grade_point?: number | null;
  description?: string;
}

export interface ComponentWeight {
  key: string;
  label?: string;
  weight_pct: number;
}

export interface ResultPolicyVersion {
  id: string;
  policy_code: string;
  name: string;
  campus_code: string;
  academic_session_id: string | null;
  exam_term_id: string | null;
  class_id: string | null;
  subject_id: string | null;
  version_number: number;
  approval_status: "draft" | "approved" | "superseded" | string;
  grading_bands_json: PolicyGradingBand[];
  component_weights_json: ComponentWeight[];
  rounding_mode: RoundingMode;
  precision_digits: number;
  pass_percentage: number | null;
  subject_min_pass_pct: number | null;
  max_compartment_subjects: number;
  require_attendance_min_pct: number | null;
  exclude_exempt_from_total: boolean;
  requires_maker_checker: boolean;
  created_at?: string;
}

export interface ResultHandoffRecord {
  id: string;
  exam_term_id: string;
  exam_schedule_id: string;
  class_id?: string | null;
  subject_id?: string | null;
  source_version: number;
  status: string;
  payload_sha256: string;
  created_at: string;
}

export interface ResultBatch {
  id: string;
  academic_session_id: string;
  exam_term_id: string;
  class_id: string;
  section_id: string;
  campus_code: string;
  policy_version_id: string;
  status: BatchStatus;
  batch_version: number;
  optimistic_version: number;
  is_amendment?: boolean;
  amendment_reason?: string | null;
  rejection_reason?: string | null;
  published_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SubjectResultEntry {
  subject_id?: string;
  subject_name?: string;
  subject_code?: string;
  theory_marks?: number | null;
  internal_marks?: number | null;
  total_obtained?: number | null;
  total_max?: number | null;
  percentage?: number | null;
  grade?: string | null;
  grade_point?: number | null;
  status?: string | null;
  attendance_flag?: string | null;
}

export interface ReportCardVersion {
  id: string;
  batch_id?: string;
  academic_session_id?: string;
  exam_term_id: string;
  class_id?: string;
  section_id?: string;
  student_id: string;
  version_number?: number;
  status: string;
  verification_code?: string | null;
  payload_sha256?: string | null;
  document_handoff_status?: string | null;
  published_at?: string | null;
  revoked_at?: string | null;
  revocation_reason?: string | null;
  authority_source?: "m10_canonical" | "legacy_026";
  school_snapshot_json?: { name?: string; slug?: string; board?: string } | null;
  academic_snapshot_json?: {
    academic_session?: string;
    term_name?: string;
    term_code?: string;
    class_name?: string;
    section_name?: string;
  } | null;
  result_snapshot_json?: {
    student_id?: string;
    subjects?: SubjectResultEntry[];
    total_obtained?: number | null;
    total_max?: number | null;
    overall_pct?: number | null;
    overall_grade?: string | null;
    gpa?: number | null;
    result_status?: ResultStatus | string;
    eligibility_status?: string | null;
    missing_subjects?: string[];
    compartment_subjects?: string[];
  } | null;
  attendance_snapshot_json?: {
    total_days?: number;
    present_days?: number;
    percentage?: number;
  } | null;
  teacher_remarks?: string | null;
  principal_remarks?: string | null;
}

export interface StudentPerformanceInput {
  student_id: string;
  student_name?: string;
  overall_pct: number | null;
  overall_grade: string | null;
  result_status: string;
  total_obtained?: number | null;
  total_max?: number | null;
}

export interface ClassAnalyticsSummary {
  total: number;
  passed: number;
  failed: number;
  compartment: number;
  incompleteOrWithheld: number;
  passPct: number | null;
  avgPct: number | null;
  highestPct: number | null;
  gradeDistribution: Array<{ grade: string; count: number; pct: number }>;
  meritList: Array<StudentPerformanceInput & { rank: number }>;
}

export function validateGradingBands(
  bands: readonly PolicyGradingBand[],
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (bands.length === 0) {
    return { valid: false, errors: ["At least one grading band is required."] };
  }
  const seenGrades = new Set<string>();
  const sorted = [...bands].sort((a, b) => a.min_pct - b.min_pct);

  for (let i = 0; i < sorted.length; i += 1) {
    const b = sorted[i];
    if (!b) continue;
    const label = b.grade.trim();
    if (!label) errors.push(`Band #${i + 1} is missing a grade label.`);
    if (seenGrades.has(label.toUpperCase())) {
      errors.push(`Duplicate grade label "${label}".`);
    }
    seenGrades.add(label.toUpperCase());

    if (b.min_pct < 0 || b.max_pct > 100 || b.min_pct > b.max_pct) {
      errors.push(`Invalid percentage range for grade "${label}" (${b.min_pct}–${b.max_pct}).`);
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (prev && b.min_pct <= prev.max_pct) {
        errors.push(`Grade "${label}" overlaps with "${prev.grade}".`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function computeClassAnalytics(
  records: readonly StudentPerformanceInput[],
): ClassAnalyticsSummary {
  let passed = 0;
  let failed = 0;
  let compartment = 0;
  let incompleteOrWithheld = 0;
  let pctSum = 0;
  let pctCount = 0;
  let highestPct: number | null = null;

  const gradeCounts = new Map<string, number>();

  for (const r of records) {
    if (r.result_status === "pass" || r.result_status === "exempt") passed += 1;
    else if (r.result_status === "fail" || r.result_status === "needs_improvement") failed += 1;
    else if (r.result_status === "compartment") compartment += 1;
    else incompleteOrWithheld += 1;

    if (typeof r.overall_pct === "number" && !Number.isNaN(r.overall_pct)) {
      pctSum += r.overall_pct;
      pctCount += 1;
      if (highestPct === null || r.overall_pct > highestPct) {
        highestPct = r.overall_pct;
      }
    }

    const grade = (r.overall_grade ?? "Ungraded").trim() || "Ungraded";
    gradeCounts.set(grade, (gradeCounts.get(grade) ?? 0) + 1);
  }

  const total = records.length;
  const passPct = total > 0 ? Math.round((passed / total) * 1000) / 10 : null;
  const avgPct = pctCount > 0 ? Math.round((pctSum / pctCount) * 10) / 10 : null;

  const gradeDistribution = [...gradeCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([grade, count]) => ({
      grade,
      count,
      pct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    }));

  // Merit list: passed students with numeric overall_pct, standard competition ranking (1, 2, 2, 4)
  const eligible = records
    .filter(
      (r) =>
        (r.result_status === "pass" || r.result_status === "exempt") &&
        typeof r.overall_pct === "number",
    )
    .sort((a, b) => (b.overall_pct ?? 0) - (a.overall_pct ?? 0));

  const meritList: Array<StudentPerformanceInput & { rank: number }> = [];
  let prevPct: number | null = null;
  let prevRank = 0;
  for (let i = 0; i < eligible.length; i += 1) {
    const item = eligible[i];
    if (!item) continue;
    const rank = prevPct !== null && item.overall_pct === prevPct ? prevRank : i + 1;
    meritList.push({ ...item, rank });
    prevPct = item.overall_pct;
    prevRank = rank;
  }

  return {
    total,
    passed,
    failed,
    compartment,
    incompleteOrWithheld,
    passPct,
    avgPct,
    highestPct,
    gradeDistribution,
    meritList,
  };
}

export function formatResultStatusLabel(status: string): {
  label: string;
  tone: "emerald" | "rose" | "amber" | "slate" | "sky" | "gold" | "navy";
} {
  switch (status) {
    case "pass":
      return { label: "Pass", tone: "emerald" };
    case "fail":
      return { label: "Fail", tone: "rose" };
    case "compartment":
      return { label: "Compartment", tone: "amber" };
    case "needs_improvement":
      return { label: "Needs Improvement", tone: "amber" };
    case "withheld":
      return { label: "Withheld", tone: "rose" };
    case "incomplete":
      return { label: "Incomplete", tone: "slate" };
    case "exempt":
      return { label: "Exempt", tone: "sky" };
    default:
      return { label: status.replace(/_/g, " "), tone: "navy" };
  }
}

export function generateResultIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`.slice(0, 150);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildResultsCsv(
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
    // Special case: M25 document-handoff intentionally returns HTTP 501 with `{ handoff }`
    if (res.status === 501 && data && typeof data === "object" && "handoff" in data) {
      return data as T;
    }
    const errObj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.message === "string" && errObj.message) ||
      (typeof errObj.error === "string" && errObj.error) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const resultsApi = {
  // Policies
  listPolicies: (policyCode?: string) => {
    const qs = policyCode ? `?policy_code=${encodeURIComponent(policyCode)}` : "";
    return apiFetch<{ items: ResultPolicyVersion[] }>(`/api/v1/results/policies${qs}`);
  },

  createPolicy: (payload: {
    policy_code: string;
    name: string;
    campus_code?: string;
    academic_session_id?: string;
    exam_term_id?: string;
    class_id?: string;
    grading_bands_json: PolicyGradingBand[];
    component_weights_json?: ComponentWeight[];
    rounding_mode: RoundingMode;
    precision_digits: number;
    pass_percentage?: number | null;
    subject_min_pass_pct?: number | null;
    max_compartment_subjects: number;
    require_attendance_min_pct?: number | null;
    exclude_exempt_from_total: boolean;
    requires_maker_checker: boolean;
  }) =>
    apiFetch<{ policy: ResultPolicyVersion }>("/api/v1/results/policies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  approvePolicy: (policyId: string) =>
    apiFetch<{ policy: ResultPolicyVersion }>(
      `/api/v1/results/policies/${encodeURIComponent(policyId)}/approve`,
      { method: "POST" },
    ),

  // M9 Handoffs
  listHandoffs: (filters: { exam_term_id?: string; exam_schedule_id?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.exam_term_id) qs.set("exam_term_id", filters.exam_term_id);
    if (filters.exam_schedule_id) qs.set("exam_schedule_id", filters.exam_schedule_id);
    if (filters.status) qs.set("status", filters.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items: ResultHandoffRecord[] }>(`/api/v1/results/handoffs${suffix}`);
  },

  // Batches
  listBatches: (filters: { exam_term_id?: string; section_id?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.exam_term_id) qs.set("exam_term_id", filters.exam_term_id);
    if (filters.section_id) qs.set("section_id", filters.section_id);
    if (filters.status) qs.set("status", filters.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items: ResultBatch[] }>(`/api/v1/results/batches${suffix}`);
  },

  createBatch: (payload: {
    idempotency_key: string;
    academic_session_id: string;
    exam_term_id: string;
    class_id: string;
    section_id: string;
    campus_code?: string;
    policy_version_id: string;
    source_handoff_ids: string[];
  }) =>
    apiFetch<{ batch: ResultBatch; replayed: boolean }>("/api/v1/results/batches", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  calculateBatch: (batchId: string, expectedOptimisticVersion?: number) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/calculate`,
      {
        method: "POST",
        body: JSON.stringify(
          expectedOptimisticVersion != null
            ? { expected_optimistic_version: expectedOptimisticVersion }
            : {},
        ),
      },
    ),

  submitBatch: (batchId: string, payload: { reason?: string; expected_optimistic_version?: number } = {}) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/submit`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  approveBatch: (batchId: string, payload: { reason?: string; expected_optimistic_version?: number } = {}) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/approve`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  rejectBatch: (
    batchId: string,
    payload: { reason: string; expected_optimistic_version?: number },
  ) =>
    apiFetch<{ batch: ResultBatch }>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/reject`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  publishBatch: (batchId: string, expectedOptimisticVersion?: number) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/publish`,
      {
        method: "POST",
        body: JSON.stringify(
          expectedOptimisticVersion != null
            ? { expected_optimistic_version: expectedOptimisticVersion }
            : {},
        ),
      },
    ),

  amendBatch: (
    batchId: string,
    payload: {
      idempotency_key: string;
      amendment_reason: string;
      policy_version_id?: string;
      source_handoff_ids?: string[];
    },
  ) =>
    apiFetch<{ batch: ResultBatch; replayed: boolean }>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/amend`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  updateRemarks: (
    batchId: string,
    payload: {
      student_id: string;
      teacher_remarks?: string | null;
      principal_remarks?: string | null;
      expected_optimistic_version?: number;
    },
  ) =>
    apiFetch<{ record: Record<string, unknown> }>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/remarks`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  proposeModeration: (
    batchId: string,
    payload: {
      student_id?: string;
      subject_id?: string;
      scope: "class" | "subject" | "student";
      proposal_type:
        | "grace_marks"
        | "scaling"
        | "remark_override"
        | "status_override"
        | "withhold";
      proposed_delta?: number;
      proposed_value?: string;
      reason: string;
      expected_optimistic_version?: number;
    },
  ) =>
    apiFetch<{ proposal: Record<string, unknown> }>(
      `/api/v1/results/batches/${encodeURIComponent(batchId)}/moderate`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  decideModeration: (
    moderationId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<{ proposal: Record<string, unknown> }>(
      `/api/v1/results/moderations/${encodeURIComponent(moderationId)}/decide`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // Report Cards (Canonical M10 + Unified Legacy Bridge)
  listReportCardVersions: (
    filters: { exam_term_id?: string; section_id?: string; student_id?: string } = {},
  ) => {
    const qs = new URLSearchParams();
    if (filters.exam_term_id) qs.set("exam_term_id", filters.exam_term_id);
    if (filters.section_id) qs.set("section_id", filters.section_id);
    if (filters.student_id) qs.set("student_id", filters.student_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items: ReportCardVersion[] }>(
      `/api/v1/results/report-card-versions${suffix}`,
    );
  },

  listUnifiedReportCards: (
    filters: { exam_term_id?: string; section_id?: string; student_id?: string } = {},
  ) => {
    const qs = new URLSearchParams();
    if (filters.exam_term_id) qs.set("exam_term_id", filters.exam_term_id);
    if (filters.section_id) qs.set("section_id", filters.section_id);
    if (filters.student_id) qs.set("student_id", filters.student_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items: ReportCardVersion[] }>(`/api/v1/report-cards${suffix}`);
  },

  getReportCardVersion: (versionId: string) =>
    apiFetch<{ report_card: ReportCardVersion }>(
      `/api/v1/results/report-card-versions/${encodeURIComponent(versionId)}`,
    ),

  revokeReportCard: (versionId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/results/report-card-versions/${encodeURIComponent(versionId)}/revoke`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  requestDocumentHandoff: (versionId: string) =>
    apiFetch<{
      handoff: {
        status: string;
        contract: string;
        enabled: boolean;
        reason: string;
      };
    }>(
      `/api/v1/results/report-card-versions/${encodeURIComponent(versionId)}/document-handoff`,
      { method: "POST" },
    ),
};
