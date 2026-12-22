import { addDays, daysBetween, todayIst } from "@/lib/modules/family/ui-logic";
export { addDays, daysBetween, todayIst };

export const ATTENDANCE_CHOICES = [["present", "Present"], ["absent", "Absent"], ["late", "Late"], ["half_day", "Half day"], ["excused", "Excused"]] as const;
export type AttendanceChoice = (typeof ATTENDANCE_CHOICES)[number][0];
const known = new Set<string>(ATTENDANCE_CHOICES.map(([k]) => k));

/** Starting roll call: what was already marked today, otherwise everybody present. A child on approved leave starts as excused. */
export function startingRollCall(items: ReadonlyArray<{ student_id: string; attendance_today: string | null; on_approved_leave: boolean }>): Record<string, AttendanceChoice> {
  const out: Record<string, AttendanceChoice> = {};
  for (const s of items) out[s.student_id] = (s.attendance_today && known.has(s.attendance_today) ? s.attendance_today : s.on_approved_leave ? "excused" : "present") as AttendanceChoice;
  return out;
}
export function rollCallSummary(choices: Record<string, string>) {
  const c = { present: 0, absent: 0, late: 0, half_day: 0, excused: 0 } as Record<string, number>;
  for (const v of Object.values(choices)) c[v] = (c[v] ?? 0) + 1;
  return c;
}

export interface LessonDraft { section_id: string; subject_id: string; plan_date: string; period_no: string; title: string; objectives: string }
export function checkLessonDraft(d: LessonDraft, today: string = todayIst()): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!d.section_id) errors.section_id = "Choose the class.";
  if (!d.subject_id) errors.subject_id = "Choose the subject.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.plan_date)) errors.plan_date = "Choose the lesson date.";
  else if (d.plan_date < addDays(today, -30) || d.plan_date > addDays(today, 180)) errors.plan_date = "The date must be within the last 30 days and the next 6 months.";
  if (d.period_no && !(Number.isInteger(Number(d.period_no)) && Number(d.period_no) >= 1 && Number(d.period_no) <= 12)) errors.period_no = "Period must be 1 to 12.";
  if (d.title.trim().length < 3) errors.title = "Add a title.";
  if (d.objectives.trim().length < 3) errors.objectives = "Add the learning objectives.";
  return { ok: Object.keys(errors).length === 0, errors };
}

/** One student's marks as typed. Blank means not entered; the absent flag allows blank marks. */
export interface MarkDraft { theory: string; internal: string; flag: "present" | "absent" | "medical_exempt" }
export function checkMarkDraft(d: MarkDraft, max: { theory: number; internal: number }): { ok: boolean; error?: string } {
  if (d.flag !== "present") return { ok: true };
  for (const [label, raw, cap] of [["Theory", d.theory, max.theory], ["Internal", d.internal, max.internal]] as const) {
    if (raw.trim() === "") continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label} marks must be a number, 0 or more.` };
    if (n > cap) return { ok: false, error: `${label} marks cannot be more than ${cap}.` };
  }
  return { ok: true };
}
export const numOrNull = (s: string): number | null => (s.trim() === "" ? null : Number(s));
export const marksProgress = (r: { students: number; entered: number }): number => (r.students <= 0 ? 0 : Math.min(100, Math.round((r.entered / r.students) * 100)));

export const LEAVE_TYPE_LABEL: Record<string, string> = { cl: "Casual leave", sl: "Sick leave", el: "Earned leave", maternity: "Maternity leave", paternity: "Paternity leave", lwp: "Leave without pay" };
export function checkStaffLeave(d: { leave_type: string; starts_on: string; ends_on: string; half: boolean; reason: string }): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!LEAVE_TYPE_LABEL[d.leave_type]) errors.leave_type = "Choose a leave type.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.starts_on)) errors.starts_on = "Choose the first day.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.ends_on)) errors.ends_on = "Choose the last day.";
  if (!errors.starts_on && !errors.ends_on) { if (d.ends_on < d.starts_on) errors.ends_on = "The last day cannot be before the first day."; else if (d.half && d.starts_on !== d.ends_on) errors.ends_on = "A half day is a single day."; }
  if (d.reason.trim().length < 2) errors.reason = "Tell the school why, in a few words.";
  return { ok: Object.keys(errors).length === 0, errors };
}
