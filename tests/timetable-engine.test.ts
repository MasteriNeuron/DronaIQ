import { describe, expect, it } from "vitest";
import {
  computeTeacherWorkload,
  detectTimetableConflicts,
  suggestSubstitutes,
  validateBellSchedule,
  type StaffCandidateProfile,
  type SubstitutionRecord,
  type TimetableSlotRecord,
} from "@/lib/modules/timetable/engine";

describe("timetable engine", () => {
  it("rejects overlapping or inverted bell schedule periods and accepts valid ones", () => {
    const valid = validateBellSchedule([
      { period_no: 1, label: "Assembly", kind: "assembly", start_time: "08:00", end_time: "08:20" },
      { period_no: 2, label: "Period 1", kind: "class", start_time: "08:20", end_time: "09:00" },
      { period_no: 3, label: "Break", kind: "break", start_time: "09:00", end_time: "09:15" },
    ]);
    expect(valid.valid).toBe(true);

    const overlapping = validateBellSchedule([
      { period_no: 1, label: "Period 1", kind: "class", start_time: "08:00", end_time: "08:45" },
      { period_no: 2, label: "Period 2", kind: "class", start_time: "08:40", end_time: "09:20" },
    ]);
    expect(overlapping.valid).toBe(false);

    const inverted = validateBellSchedule([
      { period_no: 1, label: "Period 1", kind: "class", start_time: "09:00", end_time: "08:30" },
    ]);
    expect(inverted.valid).toBe(false);
  });

  it("detects section, teacher, and room conflicts before DB insert", () => {
    const existing: TimetableSlotRecord[] = [
      {
        id: "slot-1",
        academic_session_id: "sess-1",
        section_id: "sec-10a",
        subject_id: "sub-math",
        staff_id: "staff-1",
        day_of_week: 1,
        period_no: 2,
        room_label: "Room 204",
        is_active: true,
      },
    ];

    const sectionClash = detectTimetableConflicts(existing, {
      academic_session_id: "sess-1",
      section_id: "sec-10a",
      subject_id: "sub-sci",
      staff_id: "staff-2",
      day_of_week: 1,
      period_no: 2,
      room_label: "Room 205",
      is_active: true,
    });
    expect(sectionClash.map((c) => c.kind)).toEqual(["section"]);

    const teacherAndRoomClash = detectTimetableConflicts(existing, {
      academic_session_id: "sess-1",
      section_id: "sec-10b",
      subject_id: "sub-math",
      staff_id: "staff-1",
      day_of_week: 1,
      period_no: 2,
      room_label: "room 204",
      is_active: true,
    });
    expect(teacherAndRoomClash.map((c) => c.kind).sort()).toEqual(["room", "teacher"]);
  });

  it("ranks smart substitute candidates while excluding absent and busy teachers", () => {
    const targetSlot: TimetableSlotRecord = {
      id: "slot-target",
      academic_session_id: "sess-1",
      section_id: "sec-10a",
      subject_id: "sub-math",
      staff_id: "staff-absent",
      day_of_week: 2,
      period_no: 3,
      room_label: "Room 101",
      is_active: true,
    };

    const allSlots: TimetableSlotRecord[] = [
      targetSlot,
      // Busy in period 3 on day 2
      {
        id: "slot-busy",
        academic_session_id: "sess-1",
        section_id: "sec-9a",
        subject_id: "sub-eng",
        staff_id: "staff-busy",
        day_of_week: 2,
        period_no: 3,
        is_active: true,
      },
      // Slot covered by existing substitution in period 3
      {
        id: "slot-sub-busy",
        academic_session_id: "sess-1",
        section_id: "sec-8a",
        subject_id: "sub-sci",
        staff_id: "staff-also-absent",
        day_of_week: 2,
        period_no: 3,
        is_active: true,
      },
      // Heavy load teacher (same subject, but 4 periods on day 2)
      ...[1, 2, 4, 5].map((p) => ({
        id: `heavy-${p}`,
        academic_session_id: "sess-1",
        section_id: `sec-${p}`,
        subject_id: "sub-math",
        staff_id: "staff-math-heavy",
        day_of_week: 2,
        period_no: p,
        is_active: true,
      })),
      // Light load math teacher (only 1 period on day 2)
      {
        id: "light-1",
        academic_session_id: "sess-1",
        section_id: "sec-7a",
        subject_id: "sub-math",
        staff_id: "staff-math-light",
        day_of_week: 2,
        period_no: 1,
        is_active: true,
      },
    ];

    const existingSubstitutions: SubstitutionRecord[] = [
      {
        id: "sub-1",
        timetable_slot_id: "slot-sub-busy",
        substitution_date: "2026-08-18",
        absent_staff_id: "staff-also-absent",
        substitute_staff_id: "staff-already-subbing",
        status: "assigned",
      },
    ];

    const staffProfiles: StaffCandidateProfile[] = [
      { id: "staff-absent", full_name: "Absent Teacher", status: "active", staff_category: "teaching" },
      { id: "staff-busy", full_name: "Busy Teacher", status: "active", staff_category: "teaching" },
      { id: "staff-already-subbing", full_name: "Already Subbing", status: "active", staff_category: "teaching" },
      { id: "staff-math-heavy", full_name: "Heavy Math", status: "active", staff_category: "teaching" },
      { id: "staff-math-light", full_name: "Light Math", status: "active", staff_category: "teaching" },
      { id: "staff-other-free", full_name: "Free History", status: "active", staff_category: "teaching" },
    ];

    const teacherSubjectMap = new Map<string, string[]>([
      ["staff-math-heavy", ["sub-math"]],
      ["staff-math-light", ["sub-math"]],
      ["staff-other-free", ["sub-hist"]],
    ]);

    const suggestions = suggestSubstitutes({
      targetSlot,
      date: "2026-08-18",
      allSlots,
      existingSubstitutions,
      absentStaffIds: ["staff-absent", "staff-also-absent"],
      staffProfiles,
      teacherSubjectMap,
    });

    const ids = suggestions.map((s) => s.staff_id);
    expect(ids).not.toContain("staff-absent");
    expect(ids).not.toContain("staff-busy");
    expect(ids).not.toContain("staff-already-subbing");
    // Light Math has +50 subject match and lower daily load than Heavy Math
    expect(suggestions[0]?.staff_id).toBe("staff-math-light");
    expect(suggestions[0]?.teaches_subject).toBe(true);
    expect(suggestions[0]?.reasons).toContain("Teaches same subject");
    expect(suggestions[1]?.staff_id).toBe("staff-math-heavy");
    expect(suggestions[2]?.staff_id).toBe("staff-other-free");
  });

  it("flags teacher overload when exceeding 6 periods/day or 30 periods/week", () => {
    const slots: TimetableSlotRecord[] = [];
    // Day 1 has 7 periods for staff-over-day
    for (let p = 1; p <= 7; p += 1) {
      slots.push({
        academic_session_id: "sess-1",
        section_id: `sec-${p}`,
        subject_id: "sub-1",
        staff_id: "staff-over-day",
        day_of_week: 1,
        period_no: p,
        is_active: true,
      });
    }
    // 6 periods/day across 6 days = 36 weekly periods (> 30) for staff-over-week
    for (let d = 1; d <= 6; d += 1) {
      for (let p = 1; p <= 6; p += 1) {
        slots.push({
          academic_session_id: "sess-1",
          section_id: `sec-w-${d}-${p}`,
          subject_id: "sub-1",
          staff_id: "staff-over-week",
          day_of_week: d,
          period_no: p,
          is_active: true,
        });
      }
    }

    const workload = computeTeacherWorkload(slots);
    const overWeek = workload.find((w) => w.staff_id === "staff-over-week");
    const overDay = workload.find((w) => w.staff_id === "staff-over-day");

    expect(overWeek?.weekly_periods).toBe(36);
    expect(overWeek?.is_overloaded).toBe(true);
    expect(overDay?.max_daily_periods).toBe(7);
    expect(overDay?.is_overloaded).toBe(true);
  });
});
