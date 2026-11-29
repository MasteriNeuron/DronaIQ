import { portalFetchJson } from "@/lib/portal/api";
import type {
  AnnouncementItem,
  ExamTermItem,
  NotificationsListResponse,
} from "@/lib/portal/types";
import type {
  AcademicSubjectItem,
  BellPeriodItem,
  BellScheduleItem,
  EnrichedScheduleEntry,
  TeacherConversationItem,
  TeacherHomeworkItem,
  TeacherPortalResponse,
  TeacherSecondaryData,
} from "./types";

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function emptySecondaryData(): TeacherSecondaryData {
  return {
    bellPeriodsByNo: {},
    bellScheduleName: null,
    homework: [],
    homeworkUnavailableReason: null,
    subjectsById: {},
    conversations: [],
    conversationsUnavailableReason: null,
    announcements: [],
    announcementsUnavailableReason: null,
    notifications: null,
    examTerms: [],
  };
}

/**
 * Fetches the authoritative Teacher Workspace bootstrap payload from GET /api/v1/portal/teacher.
 */
export async function fetchTeacherDashboard(
  signal?: AbortSignal,
): Promise<TeacherPortalResponse> {
  return portalFetchJson<TeacherPortalResponse>("/api/v1/portal/teacher", { signal });
}

/**
 * Concurrently fetches verified secondary endpoints relevant to a teacher's daily workflow.
 * Individual secondary failures degrade gracefully without hiding primary workspace data.
 */
export async function fetchTeacherSecondaryData(
  signal?: AbortSignal,
): Promise<TeacherSecondaryData> {
  const [
    bellRes,
    homeworkRes,
    subjectsRes,
    conversationsRes,
    announcementsRes,
    notificationsRes,
    examTermsRes,
  ] = await Promise.allSettled([
    portalFetchJson<{ items: BellScheduleItem[] }>("/api/v1/timetable/bell-schedules", {
      signal,
    }),
    portalFetchJson<{ items: TeacherHomeworkItem[] }>("/api/v1/homework", { signal }),
    portalFetchJson<{ items: AcademicSubjectItem[]; total: number }>(
      "/api/v1/academics/subjects?limit=200",
      { signal },
    ),
    portalFetchJson<{ items: TeacherConversationItem[] }>(
      "/api/v1/messages/conversations?limit=8",
      { signal },
    ),
    portalFetchJson<{ items: AnnouncementItem[] }>(
      "/api/v1/announcements?limit=5&status=published",
      { signal },
    ),
    portalFetchJson<NotificationsListResponse>("/api/v1/notifications?unread=1&limit=10", {
      signal,
    }),
    portalFetchJson<{ items: ExamTermItem[] }>("/api/v1/exams/terms", { signal }),
  ]);

  if (signal?.aborted) {
    return emptySecondaryData();
  }

  for (const res of [
    bellRes,
    homeworkRes,
    subjectsRes,
    conversationsRes,
    announcementsRes,
    notificationsRes,
    examTermsRes,
  ]) {
    if (res.status === "rejected" && isAbortError(res.reason)) {
      return emptySecondaryData();
    }
  }

  const bellSchedules = bellRes.status === "fulfilled" ? bellRes.value.items ?? [] : [];
  const activeSchedule =
    bellSchedules.find((s) => s.is_active && Array.isArray(s.periods_json) && s.periods_json.length > 0) ??
    bellSchedules.find((s) => Array.isArray(s.periods_json) && s.periods_json.length > 0) ??
    null;

  const bellPeriodsByNo: Record<number, BellPeriodItem> = {};
  if (activeSchedule) {
    for (const period of activeSchedule.periods_json) {
      if (period.kind === "class" && !bellPeriodsByNo[period.period_no]) {
        bellPeriodsByNo[period.period_no] = period;
      }
    }
  }

  const subjectsList = subjectsRes.status === "fulfilled" ? subjectsRes.value.items ?? [] : [];
  const subjectsById: Record<string, AcademicSubjectItem> = {};
  for (const subject of subjectsList) {
    subjectsById[subject.id] = subject;
  }

  const homework = homeworkRes.status === "fulfilled" ? homeworkRes.value.items ?? [] : [];
  const homeworkUnavailableReason =
    homeworkRes.status === "rejected"
      ? homeworkRes.reason instanceof Error
        ? homeworkRes.reason.message
        : "Homework assignments could not be loaded."
      : null;

  const conversations =
    conversationsRes.status === "fulfilled" ? conversationsRes.value.items ?? [] : [];
  const conversationsUnavailableReason =
    conversationsRes.status === "rejected"
      ? conversationsRes.reason instanceof Error
        ? conversationsRes.reason.message
        : "Parent conversations could not be loaded."
      : null;

  const announcements =
    announcementsRes.status === "fulfilled" ? announcementsRes.value.items ?? [] : [];
  const announcementsUnavailableReason =
    announcementsRes.status === "rejected"
      ? announcementsRes.reason instanceof Error
        ? announcementsRes.reason.message
        : "School notices could not be loaded."
      : null;

  return {
    bellPeriodsByNo,
    bellScheduleName: activeSchedule?.name ?? null,
    homework,
    homeworkUnavailableReason,
    subjectsById,
    conversations,
    conversationsUnavailableReason,
    announcements,
    announcementsUnavailableReason,
    notifications: notificationsRes.status === "fulfilled" ? notificationsRes.value : null,
    examTerms: examTermsRes.status === "fulfilled" ? examTermsRes.value.items ?? [] : [],
  };
}

/**
 * Returns current `HH:MM` (24-hour) clock string in `Asia/Kolkata`.
 */
export function getIstCurrentHm(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  }).formatToParts(now);

  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

/**
 * Merges regular `timetable_today` and `substitutions_today` in ascending `period_no` order
 * and enriches periods with bell schedule start/end times only when available.
 */
export function buildTodaySchedule(
  primary: TeacherPortalResponse,
  bellPeriodsByNo: Record<number, BellPeriodItem>,
): EnrichedScheduleEntry[] {
  const regular: EnrichedScheduleEntry[] = primary.timetable_today.map((slot, idx) => {
    const bell = bellPeriodsByNo[slot.period_no];
    return {
      key: `reg-${slot.period_no}-${slot.section}-${slot.subject}-${idx}`,
      period_no: slot.period_no,
      section: slot.section,
      subject: slot.subject,
      room: slot.room ?? null,
      isSubstitution: false,
      periodLabel: bell?.label ?? null,
      start_time: bell?.start_time ?? null,
      end_time: bell?.end_time ?? null,
    };
  });

  const subs: EnrichedScheduleEntry[] = primary.substitutions_today.map((sub, idx) => {
    const bell = bellPeriodsByNo[sub.period_no];
    return {
      key: `sub-${sub.period_no}-${sub.section}-${sub.subject}-${idx}`,
      period_no: sub.period_no,
      section: sub.section,
      subject: sub.subject,
      room: null,
      isSubstitution: true,
      periodLabel: bell?.label ?? null,
      start_time: bell?.start_time ?? null,
      end_time: bell?.end_time ?? null,
    };
  });

  return [...regular, ...subs].sort((a, b) => {
    if (a.period_no !== b.period_no) return a.period_no - b.period_no;
    return Number(a.isSubstitution) - Number(b.isSubstitution);
  });
}

export type SchedulePeriodTiming = "in_progress" | "upcoming" | "completed" | "unscheduled_time";

/**
 * Determines timing state for a period ONLY when real bell schedule times exist.
 * Returns `unscheduled_time` when bell times are unavailable so we never fabricate status.
 */
export function getPeriodTimingStatus(
  entry: EnrichedScheduleEntry,
  nowHm: string,
): SchedulePeriodTiming {
  if (!entry.start_time || !entry.end_time) return "unscheduled_time";
  if (nowHm >= entry.start_time && nowHm < entry.end_time) return "in_progress";
  if (nowHm < entry.start_time) return "upcoming";
  return "completed";
}

export interface NextClassResolution {
  status: "active" | "upcoming" | "finished_today" | "unverified_times" | "none";
  entry: EnrichedScheduleEntry | null;
}

/**
 * Identifies the featured Next Class from actual timetable and bell-schedule records.
 */
export function resolveNextClass(
  entries: readonly EnrichedScheduleEntry[],
  nowHm: string,
): NextClassResolution {
  if (entries.length === 0) {
    return { status: "none", entry: null };
  }

  const withTimes = entries.filter((e) => e.start_time && e.end_time);
  if (withTimes.length === 0) {
    return { status: "unverified_times", entry: entries[0] ?? null };
  }

  const active = entries.find((e) => getPeriodTimingStatus(e, nowHm) === "in_progress");
  if (active) {
    return { status: "active", entry: active };
  }

  const upcoming = entries.find((e) => getPeriodTimingStatus(e, nowHm) === "upcoming");
  if (upcoming) {
    return { status: "upcoming", entry: upcoming };
  }

  return { status: "finished_today", entry: null };
}
