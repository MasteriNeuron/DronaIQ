export type BellPeriodKind = "class" | "break" | "assembly" | "lunch";

export interface BellPeriod {
  period_no: number;
  label: string;
  kind: BellPeriodKind;
  start_time: string;
  end_time: string;
}

export interface BellSchedule {
  id: string;
  tenant_id: string;
  wing_id: string | null;
  name: string;
  is_active: boolean;
  periods_json: BellPeriod[];
  created_at?: string;
}

export interface TimetableSlot {
  id: string;
  tenant_id?: string;
  academic_session_id: string;
  section_id: string;
  subject_id: string;
  staff_id: string;
  day_of_week: number; // 1=Mon..6=Sat
  period_no: number; // 1..12
  room_label: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface SubstitutionItem {
  id: string;
  tenant_id?: string;
  timetable_slot_id: string;
  substitution_date: string;
  absent_staff_id: string;
  substitute_staff_id: string;
  reason: string | null;
  status: "assigned" | "completed" | "cancelled";
  assigned_by?: string | null;
  created_at?: string;
}

export interface SubstituteCandidate {
  staff_id: string;
  full_name: string;
  score: number;
  daily_periods: number;
  weekly_periods: number;
  teaches_subject: boolean;
  reasons: string[];
}

export interface SuggestSubstitutionsResponse {
  date: string;
  day_of_week: number;
  absent_staff_id: string;
  slots: Array<{
    slot: TimetableSlot;
    suggestions: SubstituteCandidate[];
  }>;
}

export interface TeacherWorkloadItem {
  staff_id: string;
  weekly_periods: number;
  daily_periods: Record<number, number>;
  max_daily_periods: number;
  is_overloaded: boolean;
  overload_reasons: string[];
}

export interface TeacherSelfServiceTimetable {
  date: string;
  week_start: string;
  periods: BellPeriod[];
  slots: Array<{
    slot_id: string;
    day_of_week: number;
    period_no: number;
    section_id: string;
    section: string;
    subject: string;
    room: string | null;
  }>;
  cover_given: Array<{
    date: string;
    day_of_week: number;
    period_no: number;
    section: string;
    subject: string;
  }>;
  covered_by_other: Array<{
    date: string;
    period_no: number;
    substitute: string;
  }>;
}

export interface TimetableConflictClient {
  kind: "section" | "teacher" | "room";
  conflicting_slot_id?: string;
  message: string;
}

export interface RoomUtilizationRow {
  room_label: string;
  total_periods: number;
  by_day: Record<number, number>;
  unique_sections: number;
  utilization_pct: number;
}

export const WEEKDAYS = [
  { day: 1, short: "Mon", label: "Monday" },
  { day: 2, short: "Tue", label: "Tuesday" },
  { day: 3, short: "Wed", label: "Wednesday" },
  { day: 4, short: "Thu", label: "Thursday" },
  { day: 5, short: "Fri", label: "Friday" },
  { day: 6, short: "Sat", label: "Saturday" },
] as const;

export function weekdayLabel(day: number): string {
  return WEEKDAYS.find((w) => w.day === day)?.label ?? `Day ${day}`;
}

export function weekdayShort(day: number): string {
  return WEEKDAYS.find((w) => w.day === day)?.short ?? `D${day}`;
}

export function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isSundayYmd(ymd: string): boolean {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return false;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Client-side mirror of M7 bell-schedule engine validation. */
export function validateBellPeriods(
  periods: readonly BellPeriod[],
): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (periods.length === 0) {
    return { valid: false, errors: ["Add at least one period to the bell schedule."] };
  }
  const sorted = [...periods].sort((a, b) => a.period_no - b.period_no);
  const seen = new Set<number>();

  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    if (!Number.isInteger(cur.period_no) || cur.period_no < 1 || cur.period_no > 15) {
      errors.push(`Period number ${cur.period_no} must be between 1 and 15.`);
    }
    if (seen.has(cur.period_no)) {
      errors.push(`Duplicate period number ${cur.period_no}.`);
    }
    seen.add(cur.period_no);

    if (!cur.label.trim()) {
      errors.push(`Period ${cur.period_no} requires a label.`);
    }
    if (!TIME_RE.test(cur.start_time) || !TIME_RE.test(cur.end_time)) {
      errors.push(`Period ${cur.period_no} must use 24-hour HH:MM times.`);
      continue;
    }
    const startMin = toMinutes(cur.start_time);
    const endMin = toMinutes(cur.end_time);
    if (endMin <= startMin) {
      errors.push(`Period ${cur.period_no} (${cur.label}) end time must be after start time.`);
    }
    if (i > 0) {
      const prev = sorted[i - 1]!;
      if (TIME_RE.test(prev.end_time) && startMin < toMinutes(prev.end_time)) {
        errors.push(
          `Period ${cur.period_no} (${cur.start_time}–${cur.end_time}) overlaps Period ${prev.period_no} (${prev.start_time}–${prev.end_time}).`,
        );
      }
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

/** Client-side live conflict detector for drag-and-drop & modal preview (mirrors engine.ts). */
export function detectClientConflicts(
  existingSlots: readonly TimetableSlot[],
  candidate: Omit<TimetableSlot, "id"> & { id?: string },
): TimetableConflictClient[] {
  if (!candidate.is_active) return [];
  const conflicts: TimetableConflictClient[] = [];
  const candidateRoom = candidate.room_label?.trim() || null;

  for (const slot of existingSlots) {
    if (!slot.is_active) continue;
    if (candidate.id && slot.id === candidate.id) continue;
    if (slot.academic_session_id !== candidate.academic_session_id) continue;
    if (slot.day_of_week !== candidate.day_of_week || slot.period_no !== candidate.period_no) continue;

    if (slot.section_id === candidate.section_id) {
      conflicts.push({
        kind: "section",
        conflicting_slot_id: slot.id,
        message: `Section already has a class on ${weekdayShort(candidate.day_of_week)} P${candidate.period_no}.`,
      });
    }
    if (slot.staff_id === candidate.staff_id) {
      conflicts.push({
        kind: "teacher",
        conflicting_slot_id: slot.id,
        message: `Teacher is already booked on ${weekdayShort(candidate.day_of_week)} P${candidate.period_no}.`,
      });
    }
    const slotRoom = slot.room_label?.trim() || null;
    if (candidateRoom && slotRoom && candidateRoom.toLowerCase() === slotRoom.toLowerCase()) {
      conflicts.push({
        kind: "room",
        conflicting_slot_id: slot.id,
        message: `Room "${candidateRoom}" is already occupied on ${weekdayShort(candidate.day_of_week)} P${candidate.period_no}.`,
      });
    }
  }
  return conflicts;
}

const SUBJECT_SWATCHES = [
  { bg: "#eef4ff", border: "#2b59c3", text: "#1a367c" },
  { bg: "#fdf5e6", border: "#c99a2e", text: "#78530b" },
  { bg: "#ecfdf5", border: "#0f766e", text: "#115e59" },
  { bg: "#f5f3ff", border: "#6d28d9", text: "#4c1d95" },
  { bg: "#fff1f2", border: "#be123c", text: "#881337" },
  { bg: "#ecfeff", border: "#0e7490", text: "#155e75" },
  { bg: "#fefce8", border: "#a16207", text: "#713f12" },
  { bg: "#f0fdf4", border: "#15803d", text: "#14532d" },
] as const;

export function subjectPalette(seed: string): (typeof SUBJECT_SWATCHES)[number] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_SWATCHES[hash % SUBJECT_SWATCHES.length]!;
}

/** Derives classroom utilization metrics from active timetable slots. */
export function computeRoomUtilization(
  slots: readonly TimetableSlot[],
  maxWeeklyPeriods = 48,
): RoomUtilizationRow[] {
  const byRoom = new Map<
    string,
    { label: string; total: number; byDay: Record<number, number>; sections: Set<string> }
  >();

  for (const slot of slots) {
    if (!slot.is_active) continue;
    const raw = slot.room_label?.trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    let entry = byRoom.get(key);
    if (!entry) {
      entry = { label: raw, total: 0, byDay: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }, sections: new Set() };
      byRoom.set(key, entry);
    }
    entry.total += 1;
    entry.byDay[slot.day_of_week] = (entry.byDay[slot.day_of_week] ?? 0) + 1;
    entry.sections.add(slot.section_id);
  }

  return [...byRoom.values()]
    .map((r) => ({
      room_label: r.label,
      total_periods: r.total,
      by_day: r.byDay,
      unique_sections: r.sections.size,
      utilization_pct: maxWeeklyPeriods > 0 ? Math.min(100, Math.round((r.total / maxWeeklyPeriods) * 100)) : 0,
    }))
    .sort((a, b) => b.total_periods - a.total_periods || a.room_label.localeCompare(b.room_label));
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>): string {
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

export const timetableApi = {
  listBellSchedules: () => apiFetch<{ items: BellSchedule[] }>("/api/v1/timetable/bell-schedules"),

  createBellSchedule: (payload: {
    wing_id?: string | null;
    name: string;
    is_active?: boolean;
    periods_json: BellPeriod[];
  }) =>
    apiFetch<BellSchedule>("/api/v1/timetable/bell-schedules", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listSlots: (params: {
    academic_session_id?: string;
    section_id?: string;
    staff_id?: string;
    day_of_week?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.academic_session_id) qs.set("academic_session_id", params.academic_session_id);
    if (params.section_id) qs.set("section_id", params.section_id);
    if (params.staff_id) qs.set("staff_id", params.staff_id);
    if (params.day_of_week) qs.set("day_of_week", String(params.day_of_week));
    const q = qs.toString();
    return apiFetch<{ items: TimetableSlot[] }>(`/api/v1/timetable/slots${q ? `?${q}` : ""}`);
  },

  createSlot: (payload: {
    academic_session_id: string;
    section_id: string;
    subject_id: string;
    staff_id: string;
    day_of_week: number;
    period_no: number;
    room_label?: string | null;
    is_active?: boolean;
  }) =>
    apiFetch<TimetableSlot>("/api/v1/timetable/slots", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSlot: (
    id: string,
    payload: {
      subject_id?: string;
      staff_id?: string;
      day_of_week?: number;
      period_no?: number;
      room_label?: string | null;
      is_active?: boolean;
    },
  ) =>
    apiFetch<TimetableSlot>(`/api/v1/timetable/slots/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteSlot: (id: string) =>
    apiFetch<{ deleted: boolean; id: string }>(`/api/v1/timetable/slots/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getWorkload: (academicSessionId: string) =>
    apiFetch<{ items: TeacherWorkloadItem[] }>(
      `/api/v1/timetable/workload?academic_session_id=${encodeURIComponent(academicSessionId)}`,
    ),

  listSubstitutions: (params?: { date?: string; substitute_staff_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.date) qs.set("date", params.date);
    if (params?.substitute_staff_id) qs.set("substitute_staff_id", params.substitute_staff_id);
    const q = qs.toString();
    return apiFetch<{ items: SubstitutionItem[] }>(`/api/v1/timetable/substitutions${q ? `?${q}` : ""}`);
  },

  suggestSubstitutions: (payload: {
    date: string;
    absent_staff_id: string;
    academic_session_id: string;
  }) =>
    apiFetch<SuggestSubstitutionsResponse>("/api/v1/timetable/substitutions/suggest", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  assignSubstitution: (payload: {
    timetable_slot_id: string;
    substitution_date: string;
    absent_staff_id: string;
    substitute_staff_id: string;
    reason?: string | null;
  }) =>
    apiFetch<SubstitutionItem>("/api/v1/timetable/substitutions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  cancelSubstitution: (id: string) =>
    apiFetch<SubstitutionItem>(`/api/v1/timetable/substitutions/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    }),

  getTeacherSelfTimetable: (on?: string) => {
    const qs = on ? `?on=${encodeURIComponent(on)}` : "";
    return apiFetch<TeacherSelfServiceTimetable>(`/api/v1/teacher/timetable${qs}`);
  },
};
