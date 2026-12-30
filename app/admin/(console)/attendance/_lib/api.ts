export type StudentAttendanceStatus = "present" | "absent" | "late" | "half_day" | "excused";
export type StaffAttendanceStatus = "present" | "absent" | "late" | "half_day" | "on_leave";
export type AttendanceMode = "daily" | "period";

export interface AttendancePulseResponse {
  date: string;
  overall_attendance_pct: number | null;
  total_sections: number;
  marked_sections: number;
  unmarked_sections: Array<{ section_id: string; label: string; enrolled: number }>;
  low_attendance_sections: Array<{
    section_id: string;
    label: string;
    attendance_pct: number;
    enrolled: number;
  }>;
  total_absent: number;
  total_late: number;
}

export interface SectionDailyRecord {
  student_id: string;
  admission_no: string;
  full_name: string;
  roll_no: number | null;
  status: StudentAttendanceStatus | null;
  arrival_time: string | null;
  remarks: string | null;
  source: string | null;
}

export interface SectionDailyResponse {
  academic_session_id: string;
  section_id: string;
  date: string;
  session: {
    id: string;
    status: "draft" | "submitted" | "locked";
    submitted_at: string | null;
    locked_at: string | null;
  } | null;
  items: SectionDailyRecord[];
}

export interface MarkBatchResponse {
  attendance_session_id: string;
  status: string;
  records_upserted: number;
  events_emitted: number;
}

export interface ChronicAbsenteeItem {
  student_id: string;
  admission_no: string;
  full_name: string;
  class: string;
  section: string;
  days_marked: number;
  absent_days: number;
  attendance_pct: number | null;
  max_consecutive_absent: number;
  reasons: string[];
}

export interface ChronicAbsenteesResponse {
  academic_session_id: string;
  threshold_pct: number;
  items: ChronicAbsenteeItem[];
}

export interface MisAttendanceSummaryResponse {
  academic_session_id: string;
  school_attendance_pct: number | null;
  chronic_absentees: number;
  by_class?: Array<{ class: string; attendance_pct: number | null }>;
}

export interface StaffDailyRow {
  staff_id: string;
  employee_code: string | null;
  full_name: string;
  staff_category: string | null;
  status: StaffAttendanceStatus | null;
  check_in_at: string | null;
  check_out_at: string | null;
  source: string | null;
  remarks: string | null;
}

export interface StaffMonthlyRow {
  staff_id: string;
  employee_code: string | null;
  full_name: string;
  present: number;
  late: number;
  half_day: number;
  absent: number;
  on_leave: number;
}

export interface PersonalAttendanceDay {
  date: string;
  status: StudentAttendanceStatus;
  arrival_time: string | null;
  remarks: string | null;
}

export interface PersonalAttendanceChild {
  student_id: string;
  full_name: string;
  month: string;
  summary: {
    present: number;
    late: number;
    half_day: number;
    absent: number;
    excused: number;
    attendance_pct: number | null;
  };
  days: PersonalAttendanceDay[];
}

export interface PersonalAttendanceResponse {
  month: string;
  items: PersonalAttendanceChild[];
}

export interface RollCallStats {
  total: number;
  marked: number;
  unmarked: number;
  present: number;
  absent: number;
  late: number;
  half_day: number;
  excused: number;
  attendancePct: number | null;
}

export interface CalendarCell {
  date: string | null;
  dayNumber: number | null;
  record: PersonalAttendanceDay | null;
}

export function todayIstYmd(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function currentMonthYm(now: Date = new Date()): string {
  return todayIstYmd(now).slice(0, 7);
}

export function isFutureIstDate(ymd: string, now: Date = new Date()): boolean {
  return ymd > todayIstYmd(now);
}

/** Computes live roll-call summary matching the M8 SQL formula: (present + late + 0.5*half_day) / non-excused. */
export function computeRollCallStats(
  statuses: ReadonlyArray<StudentAttendanceStatus | null | undefined>,
): RollCallStats {
  let present = 0;
  let absent = 0;
  let late = 0;
  let half_day = 0;
  let excused = 0;
  let unmarked = 0;

  for (const s of statuses) {
    if (s === "present") present += 1;
    else if (s === "absent") absent += 1;
    else if (s === "late") late += 1;
    else if (s === "half_day") half_day += 1;
    else if (s === "excused") excused += 1;
    else unmarked += 1;
  }

  const total = statuses.length;
  const marked = total - unmarked;
  const denom = present + late + half_day + absent;
  const attendancePct =
    denom > 0 ? Math.round(((present + late + 0.5 * half_day) / denom) * 1000) / 10 : null;

  return { total, marked, unmarked, present, absent, late, half_day, excused, attendancePct };
}

/** Validates principal/office override reason for locked sessions (min 5 trimmed chars). */
export function validateOverrideReason(reason: string): { valid: boolean; error?: string } {
  const trimmed = reason.trim();
  if (trimmed.length < 5) {
    return {
      valid: false,
      error: "Provide an audit override reason of at least 5 characters to edit a locked session.",
    };
  }
  if (trimmed.length > 500) {
    return { valid: false, error: "Override reason cannot exceed 500 characters." };
  }
  return { valid: true };
}

/** Builds a Sunday-first monthly calendar matrix for YYYY-MM with attached attendance records. */
export function buildMonthlyCalendarGrid(
  monthYm: string,
  days: readonly PersonalAttendanceDay[],
): CalendarCell[] {
  const [yStr, mStr] = monthYm.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month || month < 1 || month > 12) return [];

  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const byDate = new Map(days.map((d) => [d.date, d]));

  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push({ date: null, dayNumber: null, record: null });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const ymd = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ date: ymd, dayNumber: d, record: byDate.get(ymd) ?? null });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: null, dayNumber: null, record: null });
  }
  return cells;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(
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

export const attendanceApi = {
  getPulse: (date?: string, lowPct = 85) => {
    const qs = new URLSearchParams();
    if (date) qs.set("date", date);
    qs.set("low_pct", String(lowPct));
    return apiFetch<AttendancePulseResponse>(`/api/v1/attendance/pulse?${qs.toString()}`);
  },

  getSectionDaily: (sectionId: string, date: string, academicSessionId?: string) => {
    const qs = new URLSearchParams({ date });
    if (academicSessionId) qs.set("academic_session_id", academicSessionId);
    return apiFetch<SectionDailyResponse>(
      `/api/v1/attendance/sections/${encodeURIComponent(sectionId)}/daily?${qs.toString()}`,
    );
  },

  markSession: (payload: {
    academic_session_id: string;
    section_id: string;
    attendance_date: string;
    mode: AttendanceMode;
    period_no?: number;
    subject_id?: string | null;
    override_reason?: string;
    records: Array<{
      student_id: string;
      status: StudentAttendanceStatus;
      arrival_time?: string | null;
      remarks?: string | null;
    }>;
  }) =>
    apiFetch<MarkBatchResponse>("/api/v1/attendance/sessions/mark", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  lockSession: (sessionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/attendance/sessions/${encodeURIComponent(sessionId)}/lock`,
      { method: "POST" },
    ),

  getChronicAbsentees: (params: {
    academic_session_id?: string;
    threshold_pct?: number;
    consecutive_days?: number;
    min_days?: number;
    as_of?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.academic_session_id) qs.set("academic_session_id", params.academic_session_id);
    if (params.threshold_pct != null) qs.set("threshold_pct", String(params.threshold_pct));
    if (params.consecutive_days != null) qs.set("consecutive_days", String(params.consecutive_days));
    if (params.min_days != null) qs.set("min_days", String(params.min_days));
    if (params.as_of) qs.set("as_of", params.as_of);
    return apiFetch<ChronicAbsenteesResponse>(
      `/api/v1/attendance/chronic-absentees?${qs.toString()}`,
    );
  },

  getMisSummary: (params: { academic_session_id?: string; from?: string; to?: string }) => {
    const qs = new URLSearchParams({ format: "json" });
    if (params.academic_session_id) qs.set("academic_session_id", params.academic_session_id);
    if (params.from) qs.set("from", params.from);
    if (params.to) qs.set("to", params.to);
    return apiFetch<MisAttendanceSummaryResponse>(
      `/api/v1/mis/attendance-summary?${qs.toString()}`,
    );
  },

  listStaffDaily: (date: string) =>
    apiFetch<{ date: string; items: StaffDailyRow[] }>(
      `/api/v1/staff-attendance?date=${encodeURIComponent(date)}`,
    ),

  listStaffMonthly: (month: string) =>
    apiFetch<{ month: string; items: StaffMonthlyRow[] }>(
      `/api/v1/staff-attendance?month=${encodeURIComponent(month)}`,
    ),

  markStaff: (payload: {
    attendance_date: string;
    records: Array<{
      staff_id: string;
      status: StaffAttendanceStatus;
      remarks?: string | null;
    }>;
  }) =>
    apiFetch<{ attendance_date: string; records_upserted: number }>("/api/v1/staff-attendance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reconcileBiometric: (payload: { date?: string; cutoff?: string }) =>
    apiFetch<Record<string, unknown>>("/api/v1/attendance/reconcile-biometric", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMyChildrenAttendance: (month: string) =>
    apiFetch<PersonalAttendanceResponse>(
      `/api/v1/attendance/my-children?month=${encodeURIComponent(month)}`,
    ),

  getMyStudentAttendance: (month: string) =>
    apiFetch<PersonalAttendanceResponse>(
      `/api/v1/attendance/me?month=${encodeURIComponent(month)}`,
    ),
};
