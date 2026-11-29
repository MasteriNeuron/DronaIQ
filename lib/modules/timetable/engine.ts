import type { BellPeriod } from "./schemas";

export interface TimetableSlotRecord {
  id?: string;
  academic_session_id: string;
  section_id: string;
  subject_id: string;
  staff_id: string;
  day_of_week: number; // 1=Mon..6=Sat
  period_no: number;   // 1..12
  room_label?: string | null;
  is_active: boolean;
}

export interface SubstitutionRecord {
  id?: string;
  timetable_slot_id: string;
  substitution_date: string;
  absent_staff_id: string;
  substitute_staff_id: string;
  status: "assigned" | "completed" | "cancelled";
}

export interface StaffCandidateProfile {
  id: string;
  full_name: string;
  status?: string;
  staff_category?: string;
}

export interface TimetableConflict {
  kind: "section" | "teacher" | "room";
  conflicting_slot_id?: string;
  message: string;
}

export interface SubstituteSuggestion {
  staff_id: string;
  full_name: string;
  score: number;
  daily_periods: number;
  weekly_periods: number;
  teaches_subject: boolean;
  reasons: string[];
}

export interface TeacherWorkloadSummary {
  staff_id: string;
  weekly_periods: number;
  daily_periods: Record<number, number>;
  max_daily_periods: number;
  is_overloaded: boolean;
  overload_reasons: string[];
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Validates that bell schedule periods have start_time < end_time,
 * strictly increasing period_no, and strictly non-overlapping time windows.
 */
export function validateBellSchedule(
  periods: readonly BellPeriod[],
): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (periods.length === 0) {
    return { valid: false, errors: ["Bell schedule must contain at least one period"] };
  }

  const sorted = [...periods].sort((a, b) => a.period_no - b.period_no);
  const seenNumbers = new Set<number>();

  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    if (seenNumbers.has(cur.period_no)) {
      errors.push(`Duplicate period_no ${cur.period_no}`);
    }
    seenNumbers.add(cur.period_no);

    const startMin = toMinutes(cur.start_time);
    const endMin = toMinutes(cur.end_time);
    if (endMin <= startMin) {
      errors.push(`Period ${cur.period_no} (${cur.label}) must have end_time after start_time`);
    }

    if (i > 0) {
      const prev = sorted[i - 1]!;
      const prevEnd = toMinutes(prev.end_time);
      if (startMin < prevEnd) {
        errors.push(
          `Period ${cur.period_no} (${cur.start_time}-${cur.end_time}) overlaps Period ${prev.period_no} (${prev.start_time}-${prev.end_time})`,
        );
      }
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

/**
 * Detects section, teacher, and room conflicts for an active candidate slot before hitting DB constraints.
 */
export function detectTimetableConflicts(
  existingSlots: readonly TimetableSlotRecord[],
  candidate: TimetableSlotRecord,
): TimetableConflict[] {
  if (!candidate.is_active) return [];

  const conflicts: TimetableConflict[] = [];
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
        message: `Section is already scheduled on day ${candidate.day_of_week}, period ${candidate.period_no}`,
      });
    }

    if (slot.staff_id === candidate.staff_id) {
      conflicts.push({
        kind: "teacher",
        conflicting_slot_id: slot.id,
        message: `Teacher is already booked in another class on day ${candidate.day_of_week}, period ${candidate.period_no}`,
      });
    }

    const slotRoom = slot.room_label?.trim() || null;
    if (candidateRoom && slotRoom && candidateRoom.toLowerCase() === slotRoom.toLowerCase()) {
      conflicts.push({
        kind: "room",
        conflicting_slot_id: slot.id,
        message: `Room "${candidateRoom}" is already occupied on day ${candidate.day_of_week}, period ${candidate.period_no}`,
      });
    }
  }

  return conflicts;
}

export interface SuggestSubstitutesInput {
  targetSlot: TimetableSlotRecord;
  date: string;
  allSlots: readonly TimetableSlotRecord[];
  existingSubstitutions: readonly SubstitutionRecord[];
  absentStaffIds: readonly string[];
  staffProfiles: readonly StaffCandidateProfile[];
  teacherSubjectMap?: ReadonlyMap<string, readonly string[]>;
}

/**
 * Smart Substitution Engine:
 * - Excludes absent teachers and anyone busy in `targetSlot.period_no` (regular timetable or existing substitution on `date`).
 * - Ranks available teachers by:
 *   1) Teaches the same `subject_id` (+50)
 *   2) Lowest total periods on that day (+30 inversely)
 *   3) Lowest weekly load (+20 inversely)
 * - Returns top 5 ranked candidates with clear `reasons[]`.
 */
export function suggestSubstitutes(input: SuggestSubstitutesInput): SubstituteSuggestion[] {
  const {
    targetSlot,
    date,
    allSlots,
    existingSubstitutions,
    absentStaffIds,
    staffProfiles,
    teacherSubjectMap,
  } = input;

  const activeSlots = allSlots.filter(
    (s) => s.is_active && s.academic_session_id === targetSlot.academic_session_id,
  );
  const slotById = new Map<string, TimetableSlotRecord>();
  for (const s of activeSlots) {
    if (s.id) slotById.set(s.id, s);
  }

  const excluded = new Set<string>(absentStaffIds);
  excluded.add(targetSlot.staff_id);

  // Exclude teachers busy in the same day_of_week + period_no via regular timetable
  for (const s of activeSlots) {
    if (s.day_of_week === targetSlot.day_of_week && s.period_no === targetSlot.period_no) {
      excluded.add(s.staff_id);
    }
  }

  // Exclude teachers already assigned an active substitution on `date` in the same period_no
  const extraDailyLoad = new Map<string, number>();
  for (const sub of existingSubstitutions) {
    if (sub.status === "cancelled" || sub.substitution_date !== date) continue;
    extraDailyLoad.set(sub.substitute_staff_id, (extraDailyLoad.get(sub.substitute_staff_id) ?? 0) + 1);
    const subSlot = slotById.get(sub.timetable_slot_id);
    if (subSlot && subSlot.period_no === targetSlot.period_no) {
      excluded.add(sub.substitute_staff_id);
    }
  }

  // Precompute workload and subject affinity from activeSlots + teacherSubjectMap
  const dailyCount = new Map<string, number>();
  const weeklyCount = new Map<string, number>();
  const subjectsFromSlots = new Map<string, Set<string>>();

  for (const s of activeSlots) {
    weeklyCount.set(s.staff_id, (weeklyCount.get(s.staff_id) ?? 0) + 1);
    if (s.day_of_week === targetSlot.day_of_week) {
      dailyCount.set(s.staff_id, (dailyCount.get(s.staff_id) ?? 0) + 1);
    }
    let set = subjectsFromSlots.get(s.staff_id);
    if (!set) {
      set = new Set<string>();
      subjectsFromSlots.set(s.staff_id, set);
    }
    set.add(s.subject_id);
  }

  const ranked: SubstituteSuggestion[] = [];

  for (const staff of staffProfiles) {
    if (excluded.has(staff.id)) continue;
    if (staff.status && staff.status !== "active") continue;
    if (staff.staff_category && staff.staff_category !== "teaching") continue;

    const dailyPeriods = (dailyCount.get(staff.id) ?? 0) + (extraDailyLoad.get(staff.id) ?? 0);
    const weeklyPeriods = weeklyCount.get(staff.id) ?? 0;

    const mappedSubjects = teacherSubjectMap?.get(staff.id);
    const slotSubjects = subjectsFromSlots.get(staff.id);
    const teachesSubject =
      Boolean(mappedSubjects?.includes(targetSlot.subject_id)) ||
      Boolean(slotSubjects?.has(targetSlot.subject_id));

    const subjectPoints = teachesSubject ? 50 : 0;
    // Lower daily load yields closer to 30 (e.g. 0 periods -> 30, 6 periods -> 0)
    const dailyPoints = Math.max(0, 30 - dailyPeriods * 5);
    // Lower weekly load yields closer to 20 (e.g. 0 periods -> 20, 40 periods -> 0)
    const weeklyPoints = Math.max(0, Math.round(20 - weeklyPeriods * 0.5));

    const score = subjectPoints + dailyPoints + weeklyPoints;
    const reasons: string[] = [];
    if (teachesSubject) reasons.push("Teaches same subject");
    reasons.push(`Free in period ${targetSlot.period_no}`);
    reasons.push(`${dailyPeriods} period(s) on day ${targetSlot.day_of_week}`);
    reasons.push(`${weeklyPeriods} weekly period(s)`);

    ranked.push({
      staff_id: staff.id,
      full_name: staff.full_name,
      score,
      daily_periods: dailyPeriods,
      weekly_periods: weeklyPeriods,
      teaches_subject: teachesSubject,
      reasons,
    });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.daily_periods !== b.daily_periods) return a.daily_periods - b.daily_periods;
    if (a.weekly_periods !== b.weekly_periods) return a.weekly_periods - b.weekly_periods;
    return a.full_name.localeCompare(b.full_name);
  });

  return ranked.slice(0, 5);
}

/** Computes daily & weekly period counts per teacher and flags overload (> 30/week or > 6/day). */
export function computeTeacherWorkload(slots: readonly TimetableSlotRecord[]): TeacherWorkloadSummary[] {
  const byStaff = new Map<string, Map<number, number>>();

  for (const s of slots) {
    if (!s.is_active) continue;
    let dayMap = byStaff.get(s.staff_id);
    if (!dayMap) {
      dayMap = new Map<number, number>();
      byStaff.set(s.staff_id, dayMap);
    }
    dayMap.set(s.day_of_week, (dayMap.get(s.day_of_week) ?? 0) + 1);
  }

  const summaries: TeacherWorkloadSummary[] = [];
  for (const [staffId, dayMap] of byStaff.entries()) {
    const dailyPeriods: Record<number, number> = {};
    let weeklyPeriods = 0;
    let maxDaily = 0;
    const overloadReasons: string[] = [];

    for (let d = 1; d <= 6; d += 1) {
      const cnt = dayMap.get(d) ?? 0;
      if (cnt > 0) dailyPeriods[d] = cnt;
      weeklyPeriods += cnt;
      if (cnt > maxDaily) maxDaily = cnt;
      if (cnt > 6) {
        overloadReasons.push(`Day ${d} has ${cnt} periods (limit 6)`);
      }
    }

    if (weeklyPeriods > 30) {
      overloadReasons.push(`Weekly load is ${weeklyPeriods} periods (limit 30)`);
    }

    summaries.push({
      staff_id: staffId,
      weekly_periods: weeklyPeriods,
      daily_periods: dailyPeriods,
      max_daily_periods: maxDaily,
      is_overloaded: overloadReasons.length > 0,
      overload_reasons: overloadReasons,
    });
  }

  return summaries.sort((a, b) => b.weekly_periods - a.weekly_periods);
}
