import { portalFetchJson } from "@/lib/portal/api";
import { getIstTodayYmd } from "@/lib/portal/format";
import type { ExamTermItem, NotificationsListResponse } from "@/lib/portal/types";
import type {
  HouseLeaderboardStanding,
  EnrichedStudentSlot,
  StudentAttendanceResponse,
  StudentBellPeriod,
  StudentBellSchedule,
  StudentCalendarEvent,
  StudentPortalResponse,
  StudentReportCardSummary,
  StudentSecondaryData,
} from "./types";

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function emptySecondaryData(): StudentSecondaryData {
  return {
    attendance: null,
    attendanceUnavailableReason: null,
    bellPeriodsByNo: {},
    bellScheduleName: null,
    examTerms: [],
    reportCards: [],
    calendarEvents: [],
    calendarUnavailableReason: null,
    houseStandings: [],
    housesUnavailableReason: null,
    notifications: null,
  };
}

/**
 * Fetches the authoritative Student Learning Workspace payload from GET /api/v1/portal/student.
 */
export async function fetchStudentDashboard(
  signal?: AbortSignal,
): Promise<StudentPortalResponse> {
  return portalFetchJson<StudentPortalResponse>("/api/v1/portal/student", { signal });
}

/**
 * Concurrently fetches student-scoped secondary endpoints.
 * Individual endpoint errors or disabled add-ons degrade cleanly without hiding primary data.
 */
export async function fetchStudentSecondaryData(
  signal?: AbortSignal,
): Promise<StudentSecondaryData> {
  const todayYmd = getIstTodayYmd();

  const [
    attendanceRes,
    bellRes,
    termsRes,
    reportCardsRes,
    calendarRes,
    housesRes,
    notificationsRes,
  ] = await Promise.allSettled([
    portalFetchJson<StudentAttendanceResponse>("/api/v1/attendance/me", { signal }),
    portalFetchJson<{ items: StudentBellSchedule[] }>("/api/v1/timetable/bell-schedules", {
      signal,
    }),
    portalFetchJson<{ items: ExamTermItem[] }>("/api/v1/exams/terms", { signal }),
    portalFetchJson<{ items: StudentReportCardSummary[] }>("/api/v1/report-cards", { signal }),
    portalFetchJson<{ items: StudentCalendarEvent[] }>(
      `/api/v1/calendar/events?from=${encodeURIComponent(todayYmd)}`,
      { signal },
    ),
    portalFetchJson<{ standings: HouseLeaderboardStanding[] }>(
      "/api/v1/activities/houses/leaderboard",
      { signal },
    ),
    portalFetchJson<NotificationsListResponse>("/api/v1/notifications?unread=1&limit=10", {
      signal,
    }),
  ]);

  if (signal?.aborted) {
    return emptySecondaryData();
  }

  for (const res of [
    attendanceRes,
    bellRes,
    termsRes,
    reportCardsRes,
    calendarRes,
    housesRes,
    notificationsRes,
  ]) {
    if (res.status === "rejected" && isAbortError(res.reason)) {
      return emptySecondaryData();
    }
  }

  const bellSchedules = bellRes.status === "fulfilled" ? bellRes.value.items ?? [] : [];
  const activeSchedule =
    bellSchedules.find(
      (s) => s.is_active && Array.isArray(s.periods_json) && s.periods_json.length > 0,
    ) ??
    bellSchedules.find((s) => Array.isArray(s.periods_json) && s.periods_json.length > 0) ??
    null;

  const bellPeriodsByNo: Record<number, StudentBellPeriod> = {};
  if (activeSchedule) {
    for (const p of activeSchedule.periods_json) {
      if (p.kind === "class" && !bellPeriodsByNo[p.period_no]) {
        bellPeriodsByNo[p.period_no] = p;
      }
    }
  }

  return {
    attendance: attendanceRes.status === "fulfilled" ? attendanceRes.value : null,
    attendanceUnavailableReason:
      attendanceRes.status === "rejected"
        ? attendanceRes.reason instanceof Error
          ? attendanceRes.reason.message
          : "Monthly attendance summary is unavailable."
        : null,
    bellPeriodsByNo,
    bellScheduleName: activeSchedule?.name ?? null,
    examTerms: termsRes.status === "fulfilled" ? termsRes.value.items ?? [] : [],
    reportCards: reportCardsRes.status === "fulfilled" ? reportCardsRes.value.items ?? [] : [],
    calendarEvents:
      calendarRes.status === "fulfilled" ? (calendarRes.value.items ?? []).slice(0, 6) : [],
    calendarUnavailableReason:
      calendarRes.status === "rejected"
        ? calendarRes.reason instanceof Error
          ? calendarRes.reason.message
          : "School calendar events are unavailable."
        : null,
    houseStandings:
      housesRes.status === "fulfilled" ? housesRes.value.standings ?? [] : [],
    housesUnavailableReason:
      housesRes.status === "rejected"
        ? housesRes.reason instanceof Error
          ? housesRes.reason.message
          : "House standings are unavailable."
        : null,
    notifications: notificationsRes.status === "fulfilled" ? notificationsRes.value : null,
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

export function buildStudentSchedule(
  primary: StudentPortalResponse,
  bellPeriodsByNo: Record<number, StudentBellPeriod>,
): EnrichedStudentSlot[] {
  return [...primary.timetable_today]
    .sort((a, b) => a.period_no - b.period_no)
    .map((slot, idx) => {
      const bell = bellPeriodsByNo[slot.period_no];
      return {
        key: `slot-${slot.period_no}-${slot.subject}-${idx}`,
        period_no: slot.period_no,
        subject: slot.subject,
        room: slot.room ?? null,
        periodLabel: bell?.label ?? null,
        start_time: bell?.start_time ?? null,
        end_time: bell?.end_time ?? null,
      };
    });
}

export type StudentSlotTiming = "in_progress" | "upcoming" | "completed" | "unscheduled";

export function getStudentSlotTiming(
  slot: EnrichedStudentSlot,
  nowHm: string,
): StudentSlotTiming {
  if (!slot.start_time || !slot.end_time) return "unscheduled";
  if (nowHm >= slot.start_time && nowHm < slot.end_time) return "in_progress";
  if (nowHm < slot.start_time) return "upcoming";
  return "completed";
}
