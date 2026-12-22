/** Pure helpers for the parent and student screens (no network, no clock unless passed in). */
export const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const SHORT_DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const ymd = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
/** The school's day (India), whatever the browser's zone. */
export const todayIst = (now: Date = new Date()): string => ymd(new Date(now.getTime() + 330 * 60_000));
export const addDays = (day: string, n: number): string => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export const monthOf = (day: string): string => day.slice(0, 7);
export const shiftMonth = (month: string, by: number): string => { const [y, m] = month.split("-").map(Number) as [number, number]; const d = new Date(Date.UTC(y, m - 1 + by, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
export const monthLabel = (month: string): string => new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export interface GridSlot { day_of_week: number; period_no: number; subject: string; teacher: string | null; room: string | null }
export interface Grid { days: number[]; periods: number[]; cell: (day: number, period: number) => GridSlot | undefined }
/** Rows are periods, columns are the days that have any class; empty cells are simply empty. */
export function timetableGrid(slots: readonly GridSlot[]): Grid {
  const days = [...new Set(slots.map((s) => s.day_of_week))].sort((a, b) => a - b);
  const periods = [...new Set(slots.map((s) => s.period_no))].sort((a, b) => a - b);
  const map = new Map(slots.map((s) => [`${s.day_of_week}|${s.period_no}`, s]));
  return { days, periods, cell: (d, p) => map.get(`${d}|${p}`) };
}
/** "09:00:00" -> "9:00 am". Anything unexpected is shown as is, never as "NaN". */
export function clock(t: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? ""); if (!m) return t ?? "";
  const h = Number(m[1]); return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}

export interface LeaveDraft { from: string; to: string; reason: string }
export function checkLeaveDraft(d: LeaveDraft, today: string = todayIst()): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.from)) errors.from = "Choose the first day of leave.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.to)) errors.to = "Choose the last day of leave.";
  if (!errors.from && !errors.to) {
    if (d.to < d.from) errors.to = "The last day cannot be before the first day.";
    else if (daysBetween(d.from, d.to) > 60) errors.to = "Leave can cover at most 61 days. Please send a second request for a longer absence.";
    if (!errors.from && d.from < addDays(today, -7)) errors.from = "Leave can start at most 7 days ago.";
    if (!errors.from && d.from > addDays(today, 180)) errors.from = "Leave can start at most 6 months from now.";
  }
  const r = d.reason.trim();
  if (r.length < 3) errors.reason = "Tell the school why, in a few words.";
  else if (r.length > 500) errors.reason = "Please keep the reason under 500 characters.";
  return { ok: Object.keys(errors).length === 0, errors };
}

export const leaveDays = (l: { from_date: string; to_date: string }): number => daysBetween(l.from_date, l.to_date) + 1;
export const ATTENDANCE_LABEL: Record<string, string> = { present: "Present", absent: "Absent", late: "Late", half_day: "Half day", excused: "Excused" };
/** Percent as the school's own summary gives it; "No data yet" when nothing was marked. */
export const pctLabel = (p: number | null | undefined): string => (p === null || p === undefined ? "No data yet" : `${p}%`);
/** Days a month view should leave empty before day 1 (Monday first). */
export function leadingBlanks(month: string): number { const wd = new Date(`${month}-01T00:00:00Z`).getUTCDay(); return (wd + 6) % 7; }
export const TICKET_CATEGORY_LABEL: Record<string, string> = {
  academics: "Academics", teacher_conduct: "Teacher conduct", fees: "Fees", transport: "Transport", facilities: "Facilities", food: "Food", safety: "Safety", bullying: "Bullying", administration: "Administration", other: "Something else",
};
export const TICKET_KIND_LABEL: Record<string, string> = { complaint: "Complaint", feedback: "Feedback", suggestion: "Suggestion", appreciation: "Appreciation" };
export const newKey = (prefix: string): string => `${prefix}-${(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`)}`;
