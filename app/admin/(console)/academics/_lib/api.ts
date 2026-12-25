/**
 * DronaIQ M5 Academic Management — Typed API Client & Pure Domain Helpers
 * Connects strictly to verified M5 (/api/v1/academics, /api/v1/academic) and
 * adjacent read contracts (/api/v1/exams, /api/v1/timetable, /api/v1/mis, /api/v1/homework, /api/v1/activities).
 */

export type ApiResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; code?: string; status: number };

export async function m5Fetch<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const msg =
        typeof parsed.message === "string"
          ? parsed.message
          : typeof parsed.error === "string"
            ? parsed.error
            : `Request failed (${res.status})`;
      const code = typeof parsed.error === "string" ? parsed.error : undefined;
      return { ok: false, error: msg, code, status: res.status };
    }
    return { ok: true, data: parsed as T, status: res.status };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error while contacting server",
      status: 0,
    };
  }
}

/* ──────────────────────────── Core M5 Structure Types ──────────────────────────── */

export type SessionStatus = "upcoming" | "active" | "archived";
export type SubjectType = "core" | "elective" | "language" | "co_scholastic";

export interface AcademicSession {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  status?: SessionStatus;
  is_active?: boolean;
  created_at?: string;
}

export interface AcademicWing {
  id: string;
  name: string;
  sort_order: number;
}

export interface AcademicClass {
  id: string;
  wing_id: string | null;
  name: string;
  code: string;
  sort_order: number;
}

export interface AcademicSection {
  id: string;
  class_id: string;
  name: string;
  capacity: number | null;
  room_label: string | null;
}

export interface AcademicSubject {
  id: string;
  name: string;
  code: string;
  subject_type: SubjectType;
}

export interface ClassSubjectRow {
  id: string;
  academic_session_id: string;
  class_id: string;
  subject_id: string;
  is_mandatory: boolean;
}

export interface TeacherAssignmentRow {
  id: string;
  academic_session_id: string;
  staff_id: string;
  section_id: string;
  subject_id: string | null;
  is_class_teacher: boolean;
}

export interface StaffMember {
  id: string;
  full_name: string;
  employee_code?: string | null;
  designation?: string | null;
  staff_category?: string | null;
  status?: string;
}

export interface StudentSummary {
  id: string;
  full_name: string;
  admission_no?: string | null;
  class_label?: string | null;
  section?: string | null;
  section_id?: string | null;
  status?: string;
}

/* ──────────────────────────── Academic Intelligence Types ──────────────────────────── */

export type CompetencyDomain =
  | "academic"
  | "cognitive"
  | "social_emotional"
  | "physical"
  | "creative_cultural";

export type BloomLevel = "remember" | "understand" | "apply" | "analyze" | "evaluate" | "create";
export type MasteryStatus = "needs_support" | "developing" | "secure" | "exemplary";
export type EvidenceType =
  | "exam"
  | "homework"
  | "quiz"
  | "class_activity"
  | "teacher_observation"
  | "self_reflection"
  | "peer_feedback"
  | "parent_feedback";

export type InterventionType =
  | "targeted_worksheet"
  | "revision_session"
  | "small_group"
  | "one_on_one"
  | "peer_pairing"
  | "parent_sync";

export interface CurriculumFramework {
  id: string;
  name: string;
  board_code: string;
  version_label: string;
  metadata_json?: Record<string, unknown>;
}

export interface CurriculumChapter {
  id: string;
  framework_id: string;
  class_id: string;
  subject_id: string;
  chapter_no: number;
  title: string;
  title_hi?: string | null;
  sort_order: number;
}

export interface CurriculumTopic {
  id: string;
  chapter_id: string;
  topic_code: string;
  title: string;
  title_hi?: string | null;
  prerequisite_topic_id?: string | null;
  sort_order: number;
}

export interface CompetencyItem {
  id: string;
  framework_id: string;
  class_id: string;
  subject_id: string;
  topic_id?: string | null;
  code: string;
  title: string;
  title_hi?: string | null;
  description?: string | null;
  domain: CompetencyDomain;
  bloom_level: BloomLevel;
  descriptor_levels_json: string[];
}

export interface AcademicAnalyticsData {
  academic_session_id: string | null;
  heatmap: Array<{
    section: string;
    subject: string;
    average_mastery_pct: number;
    snapshots: number;
  }>;
  mastery_distribution: Record<MasteryStatus, number>;
  gaps: {
    open: number;
    resolved: number;
    resolution_rate_pct: number | null;
  };
  intervention_lift: {
    completed_measured: number;
    average_lift_pct_points: number | null;
    improved: number;
  };
}

export interface LearningGapRow {
  id: string;
  scope: "student" | "section";
  student_id: string | null;
  student_name: string | null;
  competency_id: string;
  competency_code: string;
  competency_title: string;
  gap_type: "concept_gap" | "prerequisite_gap" | "assessment_mismatch" | "recurring_struggle";
  severity: "watch" | "moderate" | "priority";
  affected_student_count: number | null;
  evidence_summary_json: Record<string, unknown>;
  status: string;
  detected_at: string;
  prerequisite_topic_id: string | null;
  prerequisite_topic_title: string | null;
}

export interface StudentCompetenciesResponse {
  student: { id: string; full_name: string; class: string | null; section: string | null };
  academic_session_id: string | null;
  audience: "staff" | "family";
  competencies: Array<{
    competency_id: string;
    code: string;
    title: string;
    domain: string;
    mastery_pct: number;
    status?: MasteryStatus;
    label?: string;
    confidence?: string;
    evidence_count?: number;
    is_published_to_parent?: boolean;
    updated_at: string;
  }>;
  recent_evidence: Array<{
    id: string;
    competency_id: string;
    evidence_type: string;
    score_pct: number | null;
    descriptor_level: string | null;
    observed_at: string;
    notes: string | null;
  }>;
  observations: Array<{
    id: string;
    domain: string;
    voice: string;
    descriptor_level: string;
    observation_text: string;
    observed_at: string;
    is_published_to_parent: boolean | null;
  }>;
}

export interface InterventionRow {
  id: string;
  academic_session_id: string;
  section_id: string;
  competency_id: string;
  gap_detection_id: string | null;
  student_ids: string[];
  intervention_type: InterventionType;
  title: string;
  action_plan: string;
  status: "recommended" | "approved" | "in_progress" | "completed" | "dismissed";
  recommended_by_system: boolean;
  baseline_mastery_pct: number | null;
  post_mastery_pct: number | null;
  outcome_summary: string | null;
  due_on: string | null;
  created_at: string;
}

export interface GradingJobRow {
  id: string;
  academic_session_id: string;
  exam_schedule_id: string | null;
  homework_assignment_id: string | null;
  section_id: string;
  student_id: string;
  status: string;
  provider_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface GradingJobDetail {
  job: GradingJobRow & { submission_storage_key?: string; rubric_json?: unknown };
  suggestions: Array<{
    id: string;
    question_ref: string;
    extracted_text: string | null;
    suggested_marks: number;
    max_marks: number;
    confidence: number | null;
    is_uncertain: boolean;
    suggested_feedback: string | null;
  }>;
  approval: {
    decision: string;
    review_note: string | null;
    decided_at?: string;
  } | null;
}

/* ──────────────────────────── Adjacent Module Integration Types ──────────────────────────── */

export interface ExamTermRow {
  id: string;
  academic_session_id: string;
  name: string;
  term_type?: string;
  starts_on?: string | null;
  ends_on?: string | null;
  status?: string;
}

export interface MisAcademicsSummary {
  students?: number;
  pass_rate_pct?: number | null;
  compartments?: number;
  average_pct?: number | null;
  by_section?: Array<{
    class: string;
    section: string;
    students: number;
    pass_rate_pct: number | null;
    average_pct: number | null;
    compartments: number;
  }>;
}

export interface TimetableWorkloadRow {
  staff_id: string;
  staff_name?: string;
  periods_per_week?: number;
  total_slots?: number;
  sections?: number;
}

export interface TimetableSlotRow {
  id: string;
  day_of_week: number;
  period_no?: number;
  slot_label?: string;
  section_id: string;
  subject_id?: string | null;
  subject_name?: string | null;
  staff_id?: string | null;
  staff_name?: string | null;
  room_label?: string | null;
}

export interface HomeworkRow {
  id: string;
  title: string;
  section_id?: string;
  subject_id?: string;
  due_date?: string | null;
  status?: string;
}

export interface SchoolEventRow {
  id: string;
  title: string;
  event_type?: string;
  starts_at?: string | null;
  ends_at?: string | null;
  status?: string;
  venue?: string | null;
}

export interface ClassroomLinkRow {
  id: string;
  title: string;
  url?: string;
  platform?: string;
  class_id?: string | null;
  section_id?: string | null;
}

export interface ReportCardRow {
  id: string;
  student_id: string;
  exam_term_id: string;
  percentage?: number | null;
  grade?: string | null;
  result_status?: string | null;
  published_at?: string | null;
}

/* ──────────────────────────── Pure Validation & Calculation Helpers ──────────────────────────── */

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidAcademicCode(code: string): boolean {
  return CODE_RE.test(code.trim());
}

export function validateSessionInput(input: {
  name: string;
  starts_on: string;
  ends_on: string;
}): string | null {
  const name = input.name.trim();
  if (name.length < 3 || name.length > 40) return "Session name must be 3–40 characters (e.g. 2026-27).";
  if (!ISO_DATE_RE.test(input.starts_on) || !ISO_DATE_RE.test(input.ends_on)) {
    return "Start and end dates must use YYYY-MM-DD format.";
  }
  if (input.ends_on <= input.starts_on) return "End date must be after start date.";
  return null;
}

export function validateTeacherAssignmentInput(input: {
  academic_session_id: string;
  staff_id: string;
  section_id: string;
  subject_id: string | null;
  is_class_teacher: boolean;
}): string | null {
  if (!input.academic_session_id) return "Select an academic session.";
  if (!input.staff_id) return "Select a teacher or staff member.";
  if (!input.section_id) return "Select a class section.";
  if (input.is_class_teacher && input.subject_id) {
    return "A Class Teacher assignment must not bind a specific subject.";
  }
  if (!input.is_class_teacher && !input.subject_id) {
    return "Select a subject for a Subject Teacher assignment, or mark as Class Teacher.";
  }
  return null;
}

export function parseDescriptorLevels(raw: string): { ok: true; levels: string[] } | { ok: false; error: string } {
  const levels = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (levels.length < 2 || levels.length > 10) {
    return { ok: false, error: "Provide 2 to 10 comma-separated descriptor levels (lowest to highest)." };
  }
  const unique = new Set(levels.map((l) => l.toLowerCase()));
  if (unique.size !== levels.length) {
    return { ok: false, error: "Descriptor levels must be distinct." };
  }
  return { ok: true, levels };
}

export function masteryBandColor(pct: number): { bg: string; text: string; label: string } {
  if (pct >= 85) return { bg: "bg-emerald-100/90 border-emerald-200", text: "text-emerald-900", label: "Exemplary" };
  if (pct >= 70) return { bg: "bg-sky-100/90 border-sky-200", text: "text-sky-900", label: "Secure" };
  if (pct >= 50) return { bg: "bg-amber-100/90 border-amber-200", text: "text-amber-900", label: "Developing" };
  return { bg: "bg-rose-100/90 border-rose-200", text: "text-rose-900", label: "Needs Support" };
}

export function buildCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const escape = (v: string | number | null | undefined): string => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function labelFor(map: Record<string, string>, id?: string | null): string {
  if (!id) return "—";
  return map[id] ?? id.slice(0, 8);
}
