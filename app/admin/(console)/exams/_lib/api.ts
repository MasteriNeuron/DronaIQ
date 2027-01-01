export type ExamTermStatus =
  | "draft"
  | "scheduled"
  | "marks_entry"
  | "moderated"
  | "published"
  | "locked";

export interface ExamTerm {
  id: string;
  academic_session_id: string;
  grading_scale_id: string | null;
  name: string;
  term_code: string;
  weightage_pct: number;
  starts_on: string | null;
  ends_on: string | null;
  status: ExamTermStatus;
}

export interface ExamSchedule {
  id: string;
  exam_term_id: string;
  class_id: string;
  subject_id: string;
  exam_date: string | null;
  start_time: string | null;
  duration_minutes: number | null;
  max_theory_marks: number;
  max_internal_marks: number;
  pass_marks: number;
  is_graded_only: boolean;
}

export interface ExamMarkRecord {
  id: string;
  exam_schedule_id: string;
  student_id: string;
  section_id: string;
  theory_marks: number | null;
  internal_marks: number | null;
  attendance_flag: "present" | "absent" | "medical_exempt";
  remarks: string | null;
  is_locked?: boolean;
  verification_status?: string | null;
}

/** One mark as the review queue shows it: who may decide it and why a mark was sent back. */
export interface MarksReviewItem {
  id: string;
  student_id: string;
  section_id: string;
  verification_status: string;
  rejection_reason: string | null;
  rejected_at: string | null;
  entered_by_user_id: string | null;
  verified_by_user_id: string | null;
  /** True when the signed-in person entered, changed or corrected this mark: they can never verify or reject it. */
  touched_by_me: boolean;
  author_known: boolean;
}

export interface MarksTrailItem {
  exam_mark_id: string;
  student_id: string;
  version: number;
  change_kind: string;
  change_reason: string | null;
  changed_by_user_id: string | null;
  changed_by_name: string | null;
  verification_status: string;
  total_marks: number | null;
  recorded_at: string;
}

export interface QuestionBankItem {
  question_id?: string;
  id?: string;
  version_id?: string;
  current_version_id?: string;
  subject_id?: string;
  class_id?: string;
  question_type?: string;
  difficulty?: string;
  bloom_level?: string;
  marks?: number;
  status?: string;
  body?: { text?: string };
  text?: string;
  tags?: string[];
}

export type QuestionType =
  | "mcq"
  | "msq"
  | "true_false"
  | "numerical"
  | "short_answer"
  | "long_answer"
  | "fill_blank"
  | "match_following";

export type QuestionDifficulty = "easy" | "medium" | "hard";
export type BloomLevel = "remember" | "understand" | "apply" | "analyze" | "evaluate" | "create";

export function validateScheduleMarks(
  maxTheory: number,
  maxInternal: number,
  passMarks: number,
): { valid: boolean; error?: string } {
  if (maxTheory < 0 || maxInternal < 0 || passMarks < 0) {
    return { valid: false, error: "Marks cannot be negative." };
  }
  const total = maxTheory + maxInternal;
  if (total <= 0) {
    return { valid: false, error: "Total max marks (theory + internal) must be greater than 0." };
  }
  if (passMarks > total) {
    return {
      valid: false,
      error: `Pass marks (${passMarks}) cannot exceed total max marks (${total}).`,
    };
  }
  return { valid: true };
}

export function computePassRate(
  marks: ReadonlyArray<{
    theory_marks: number | null;
    internal_marks: number | null;
    attendance_flag: "present" | "absent" | "medical_exempt";
  }>,
  passMarks: number,
): { appeared: number; passed: number; failed: number; absent: number; passPct: number | null } {
  let appeared = 0;
  let passed = 0;
  let failed = 0;
  let absent = 0;

  for (const m of marks) {
    if (m.attendance_flag === "absent") {
      absent += 1;
      continue;
    }
    if (m.attendance_flag === "medical_exempt") continue;
    appeared += 1;
    const total = (m.theory_marks ?? 0) + (m.internal_marks ?? 0);
    if (total >= passMarks) passed += 1;
    else failed += 1;
  }

  const passPct = appeared > 0 ? Math.round((passed / appeared) * 1000) / 10 : null;
  return { appeared, passed, failed, absent, passPct };
}

export function groupSchedulesByDate(
  schedules: readonly ExamSchedule[],
): Array<{ date: string; items: ExamSchedule[] }> {
  const map = new Map<string, ExamSchedule[]>();
  for (const s of schedules) {
    const key = s.exam_date || "Unscheduled";
    const list = map.get(key) ?? [];
    list.push(s);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => {
      if (a === "Unscheduled") return 1;
      if (b === "Unscheduled") return -1;
      return a.localeCompare(b);
    })
    .map(([date, items]) => ({
      date,
      items: [...items].sort((x, y) => (x.start_time ?? "").localeCompare(y.start_time ?? "")),
    }));
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`.slice(0, 120);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildExamCsv(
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

export const examsApi = {
  // Terms & Schedules
  listTerms: (academicSessionId?: string) => {
    const qs = academicSessionId
      ? `?academic_session_id=${encodeURIComponent(academicSessionId)}`
      : "";
    return apiFetch<{ items: ExamTerm[] }>(`/api/v1/exams/terms${qs}`);
  },

  createTerm: (payload: {
    academic_session_id: string;
    grading_scale_id?: string | null;
    name: string;
    term_code: string;
    weightage_pct: number;
    starts_on?: string | null;
    ends_on?: string | null;
  }) =>
    apiFetch<ExamTerm>("/api/v1/exams/terms", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  patchTerm: (id: string, payload: Partial<ExamTerm>) =>
    apiFetch<ExamTerm>(`/api/v1/exams/terms/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  listSchedules: (termId: string) =>
    apiFetch<{ items: ExamSchedule[] }>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/schedules`,
    ),

  createSchedule: (
    termId: string,
    payload: {
      class_id: string;
      subject_id: string;
      exam_date?: string | null;
      start_time?: string | null;
      duration_minutes?: number | null;
      max_theory_marks: number;
      max_internal_marks: number;
      pass_marks: number;
      is_graded_only?: boolean;
    },
  ) =>
    apiFetch<ExamSchedule>(`/api/v1/exams/terms/${encodeURIComponent(termId)}/schedules`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  publishSchedule: (termId: string, examScheduleId?: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/publish-schedule`,
      {
        method: "POST",
        body: JSON.stringify(examScheduleId ? { exam_schedule_id: examScheduleId } : {}),
      },
    ),

  getTermAnalytics: (termId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/analytics`,
    ),

  // Venues, Sessions, Seating & Invigilation
  upsertVenue: (payload: {
    code: string;
    name: string;
    capacity: number;
    seat_columns?: number | null;
    accessible_seats?: number;
    is_active?: boolean;
    notes?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/exams/venues", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  createSession: (payload: {
    exam_schedule_id: string;
    starts_at: string;
    ends_at: string;
    batch_label?: string;
    session_type?: "written" | "practical" | "oral" | "online";
    instructions?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/exams/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  assignRoom: (sessionId: string, payload: { venue_id: string; required_invigilators?: number }) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/sessions/${encodeURIComponent(sessionId)}/rooms`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  generateSeatingPlan: (sessionId: string, strategy: "sequential" | "alternate_section") =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/sessions/${encodeURIComponent(sessionId)}/seating-plans`,
      { method: "POST", body: JSON.stringify({ strategy }) },
    ),

  publishSeatingPlan: (planId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/seating-plans/${encodeURIComponent(planId)}/publish`,
      { method: "POST" },
    ),

  assignInvigilator: (
    sessionId: string,
    payload: { venue_id: string; staff_id: string; role: "chief" | "invigilator" | "relief" },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/sessions/${encodeURIComponent(sessionId)}/invigilators`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  respondDuty: (dutyId: string, payload: { response: "confirm" | "decline"; reason?: string }) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/duties/${encodeURIComponent(dutyId)}/respond`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  checkSessionConflicts: (sessionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/sessions/${encodeURIComponent(sessionId)}/conflicts`,
    ),

  // Registrations & Admit Cards
  populateRegistrations: (termId: string, sectionIds?: string[]) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/registrations/populate`,
      {
        method: "POST",
        body: JSON.stringify(sectionIds && sectionIds.length > 0 ? { section_ids: sectionIds } : {}),
      },
    ),

  listRegistrations: (termId: string) =>
    apiFetch<{ items: { id: string; student_id: string; class_id: string | null; student_name: string | null; roll_number: string | null; status: string; eligibility_status: string; subjects: { exam_schedule_id: string; is_mandatory: boolean }[] }[] }>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/registrations`,
    ),

  /** Sets the subjects one student sits (compulsory ones stay). A reason is recorded, and eligibility is checked again. */
  setRegistrationSubjects: (registrationId: string, examScheduleIds: string[], reason: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/registrations/${encodeURIComponent(registrationId)}/subjects`,
      { method: "POST", body: JSON.stringify({ subjects: examScheduleIds.map((id) => ({ exam_schedule_id: id })), reason }) },
    ),

  /** Puts the confirmed, eligible students registered for this subject into the session (the roster seating and invigilation work from). */
  allocateSessionCandidates: (sessionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/sessions/${encodeURIComponent(sessionId)}/candidates`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  confirmRegistration: (registrationId: string) =>
    apiFetch<{ status?: string }>(
      `/api/v1/exams/registrations/${encodeURIComponent(registrationId)}/confirm`,
      { method: "POST" },
    ),

  evaluateTermRegistrations: (termId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/registrations/evaluate`,
      { method: "POST" },
    ),

  generateAdmitCards: (termId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/terms/${encodeURIComponent(termId)}/admit-cards`,
      { method: "POST" },
    ),

  releaseAdmitCard: (versionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/admit-card-versions/${encodeURIComponent(versionId)}/release`,
      { method: "POST" },
    ),

  // Question Bank, Blueprints & Papers
  searchQuestions: (filters: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v) qs.set(k, v);
    }
    return apiFetch<unknown>(`/api/v1/exams/questions?${qs.toString()}`);
  },

  createQuestion: (payload: {
    subject_id: string;
    class_id: string;
    question_type: QuestionType;
    body: { text: string };
    options?: Array<{ key: string; text: string }> | null;
    answer: Record<string, unknown>;
    explanation?: string | null;
    marks: number;
    negative_marks?: number;
    difficulty: QuestionDifficulty;
    bloom_level: BloomLevel;
    tags?: string[];
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/exams/questions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  submitQuestionVersion: (versionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/question-versions/${encodeURIComponent(versionId)}/submit`,
      { method: "POST" },
    ),

  decideQuestionVersion: (
    versionId: string,
    payload: { decision: "approve" | "reject"; note: string },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/question-versions/${encodeURIComponent(versionId)}/decision`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  createBlueprint: (payload: {
    code: string;
    name: string;
    subject_id: string;
    class_id: string;
    config: Record<string, unknown>;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/exams/blueprints", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  validateBlueprintVersion: (versionId: string) =>
    apiFetch<{ valid?: boolean; errors?: { message: string }[] }>(
      `/api/v1/exams/blueprint-versions/${encodeURIComponent(versionId)}/validate`,
      { method: "POST" },
    ),

  submitBlueprintVersion: (versionId: string) =>
    apiFetch<{ errors?: { message: string }[]; status?: string }>(
      `/api/v1/exams/blueprint-versions/${encodeURIComponent(versionId)}/submit`,
      { method: "POST" },
    ),

  decideBlueprintVersion: (versionId: string, payload: { decision: "approve" | "reject"; note: string }) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/blueprint-versions/${encodeURIComponent(versionId)}/decision`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  generatePaper: (payload: {
    schedule_id: string;
    blueprint_version_id: string;
    sets: number;
    seed?: string;
    title?: string;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/exams/papers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  approvePaperRevision: (revisionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/paper-revisions/${encodeURIComponent(revisionId)}/approve`,
      { method: "POST" },
    ),

  publishPaperRevision: (revisionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/paper-revisions/${encodeURIComponent(revisionId)}/publish`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  // Marks Ledger, Verification & Results Handoff
  getMarks: (scheduleId: string) =>
    apiFetch<{ items: ExamMarkRecord[] }>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/marks`,
    ),

  submitMarksLedger: (
    scheduleId: string,
    idempotencyKey: string,
    rows: Array<{
      student_id: string;
      section_id: string;
      theory_marks: number | null;
      internal_marks: number | null;
      attendance_flag: "present" | "absent" | "medical_exempt";
      remarks?: string | null;
      /** Required (5+ characters) when a mark that was sent back or already verified is changed. */
      correction_note?: string;
    }>,
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/marks/submissions`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ rows }),
      },
    ),

  verifyMarks: (
    scheduleId: string,
    payload: { decision: "verify" | "reject"; reason?: string; mark_ids?: string[] },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/marks/verification`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  getMarksReview: (scheduleId: string) =>
    apiFetch<{ items: MarksReviewItem[]; can_verify: boolean; viewer_user_id: string }>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/marks/verification`,
    ),

  getMarksTrail: (scheduleId: string, studentId?: string) =>
    apiFetch<{ items: MarksTrailItem[]; viewer_user_id: string }>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/marks/history${studentId ? `?student_id=${encodeURIComponent(studentId)}` : ""}`,
    ),

  getResultsReadiness: (scheduleId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/results-readiness`,
    ),

  requestResultsHandoff: (scheduleId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/exams/schedules/${encodeURIComponent(scheduleId)}/results-handoff`,
      { method: "POST" },
    ),
};
