/**
 * DronaIQ M6 Curriculum & Lesson Planning — Typed API Client & Pure Helpers
 * Integrates strictly with verified M5 (/api/v1/academic/*, /api/v1/academics/*),
 * M20 (/api/v1/teacher/lesson-plans*, /api/v1/teacher/timetable, /api/v1/teacher/classes),
 * M7 (/api/v1/timetable/*), M9 (/api/v1/exams/terms), Homework (/api/v1/homework),
 * and M25 (/api/v1/documents).
 */

export type M6Result<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; code?: string; status: number };

export async function m6Fetch<T>(url: string, init?: RequestInit): Promise<M6Result<T>> {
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
      error: err instanceof Error ? err.message : "Network error",
      status: 0,
    };
  }
}

/* ──────────────────────────── Verified M20 Lesson Plan Types ──────────────────────────── */

export type LessonPlanStatus = "draft" | "submitted" | "approved" | "returned";

export interface LessonPlanRow {
  id: string;
  section_id: string;
  subject_id: string;
  section?: string;
  subject?: string;
  teacher?: string;
  plan_date: string;
  period_no: number | null;
  title: string;
  objectives: string;
  activities: string | null;
  resources: string | null;
  homework_note: string | null;
  status: LessonPlanStatus;
  version: number;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  updated_at: string;
}

export interface TeacherTimetableResponse {
  date: string;
  week_start: string;
  periods: Array<{ period_no?: number; label?: string; starts_at?: string; ends_at?: string }>;
  slots: Array<{
    slot_id: string;
    day_of_week: number;
    period_no: number;
    section_id: string;
    section: string;
    subject: string;
    room: string | null;
  }>;
  cover_given: Array<{ date: string; day_of_week: number; period_no: number; section: string; subject: string }>;
  covered_by_other: Array<{ date: string; period_no: number; substitute: string }>;
}

export interface TeacherClassesResponse {
  session?: { id: string; name: string } | null;
  items?: Array<{
    section_id: string;
    section_label?: string;
    class_name?: string;
    section_name?: string;
    is_class_teacher?: boolean;
    subjects?: Array<{ id: string; name: string; code?: string }>;
  }>;
}

/* ──────────────────────────── Verified M5 / M7 / M9 / M25 Types ──────────────────────────── */

export interface CurriculumFramework {
  id: string;
  name: string;
  board_code: string;
  version_label: string;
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
}

export interface CompetencyItem {
  id: string;
  framework_id: string;
  class_id: string;
  subject_id: string;
  topic_id?: string | null;
  code: string;
  title: string;
  domain: string;
  bloom_level: string;
  descriptor_levels_json: string[];
}

export interface AcademicAnalyticsData {
  academic_session_id: string | null;
  heatmap: Array<{ section: string; subject: string; average_mastery_pct: number; snapshots: number }>;
  mastery_distribution: {
    needs_support: number;
    developing: number;
    secure: number;
    exemplary: number;
  };
  gaps: { open: number; resolved: number; resolution_rate_pct: number | null };
  intervention_lift: { completed_measured: number; average_lift_pct_points: number | null; improved: number };
}

export interface ExamTermRow {
  id: string;
  academic_session_id: string;
  name: string;
  starts_on?: string | null;
  ends_on?: string | null;
  status?: string;
}

export interface HomeworkItem {
  id: string;
  title: string;
  description?: string | null;
  section_id?: string;
  subject_id?: string;
  due_date?: string | null;
  status?: string;
}

export interface DocumentRef {
  id: string;
  title?: string;
  file_name?: string;
  document_type?: string;
  category?: string;
  created_at?: string;
}

/* ──────────────────────────── Pure Validation, Calendar & Delay Helpers ──────────────────────────── */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Returns Monday..Sunday ISO dates for the week containing `anchorIso`. */
export function getWeekDates(anchorIso: string): string[] {
  const base = new Date(`${anchorIso}T00:00:00`);
  if (Number.isNaN(base.getTime())) return [];
  const jsDay = base.getDay(); // 0=Sun, 1=Mon..6=Sat
  const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
  const mon = new Date(base);
  mon.setDate(base.getDate() + diffToMon);
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(mon);
    dt.setDate(mon.getDate() + i);
    return toIsoDate(dt);
  });
}

export function shiftIsoDate(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function validateLessonPlanInput(input: {
  section_id: string;
  subject_id: string;
  plan_date: string;
  period_no: number | null;
  title: string;
  objectives: string;
}): string | null {
  if (!input.section_id) return "Select a class section.";
  if (!input.subject_id) return "Select a subject.";
  if (!ISO_DATE_RE.test(input.plan_date)) return "Plan date must use YYYY-MM-DD format.";
  if (input.period_no !== null && (input.period_no < 1 || input.period_no > 12)) {
    return "Period number must be between 1 and 12.";
  }
  const title = input.title.trim();
  if (title.length < 3 || title.length > 200) return "Title must be 3–200 characters.";
  const obj = input.objectives.trim();
  if (obj.length < 3 || obj.length > 4000) return "Learning objectives must be 3–4000 characters.";
  return null;
}

export function validateLessonPlanDecision(decision: "approved" | "returned", note: string): string | null {
  const trimmed = note.trim();
  if (trimmed.length > 1000) return "Review note cannot exceed 1000 characters.";
  if (decision === "returned" && trimmed.length < 3) {
    return "Please explain what needs to change (at least 3 characters) when returning a lesson plan.";
  }
  return null;
}

/**
 * Computes delayed/at-risk syllabus alerts strictly from real lesson plan dates & statuses.
 * - Overdue review: submitted plan whose plan_date <= todayIso
 * - Unresolved return: returned plan whose plan_date <= todayIso + 2 days
 */
export function detectDelayedPlans(
  plans: readonly LessonPlanRow[],
  todayIso: string,
): Array<{ plan: LessonPlanRow; reason: string; severity: "priority" | "warn" }> {
  const soonIso = shiftIsoDate(todayIso, 2);
  const out: Array<{ plan: LessonPlanRow; reason: string; severity: "priority" | "warn" }> = [];
  for (const p of plans) {
    if (p.status === "submitted" && p.plan_date <= todayIso) {
      out.push({
        plan: p,
        reason: `Submitted plan for ${p.plan_date} is awaiting coordinator approval`,
        severity: "priority",
      });
    } else if (p.status === "returned" && p.plan_date <= soonIso) {
      out.push({
        plan: p,
        reason: `Returned plan for ${p.plan_date} has not been resubmitted`,
        severity: "warn",
      });
    }
  }
  return out.sort((a, b) => a.plan.plan_date.localeCompare(b.plan.plan_date));
}

export function groupPlansByMonth(
  plans: readonly LessonPlanRow[],
): Array<{ month: string; total: number; approved: number; submitted: number; returned: number; draft: number }> {
  const map = new Map<string, { month: string; total: number; approved: number; submitted: number; returned: number; draft: number }>();
  for (const p of plans) {
    const month = p.plan_date.slice(0, 7);
    const cur = map.get(month) ?? { month, total: 0, approved: 0, submitted: 0, returned: 0, draft: 0 };
    cur.total += 1;
    cur[p.status] += 1;
    map.set(month, cur);
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function buildM6Csv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const esc = (v: string | number | null | undefined): string => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
}

export function downloadM6Csv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatDisplayDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
