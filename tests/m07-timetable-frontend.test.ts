import { describe, expect, it } from "vitest";
import {
  buildCsv,
  computeRoomUtilization,
  detectClientConflicts,
  isSundayYmd,
  subjectPalette,
  validateBellPeriods,
  type BellPeriod,
  type TimetableSlot,
} from "../app/admin/(console)/timetable/_lib/api";

const SESSION_A = "11111111-1111-4111-8111-111111111111";

const SAMPLE_SLOTS: TimetableSlot[] = [
  {
    id: "slot-1",
    academic_session_id: SESSION_A,
    section_id: "sec-10a",
    subject_id: "sub-math",
    staff_id: "staff-1",
    day_of_week: 1,
    period_no: 1,
    room_label: "Room 201",
    is_active: true,
  },
  {
    id: "slot-2",
    academic_session_id: SESSION_A,
    section_id: "sec-10b",
    subject_id: "sub-sci",
    staff_id: "staff-2",
    day_of_week: 1,
    period_no: 2,
    room_label: "room 201",
    is_active: true,
  },
];

describe("M7 Timetable Frontend Helpers", () => {
  it("validates non-overlapping bell periods and rejects overlaps or reversed times", () => {
    const validPeriods: BellPeriod[] = [
      { period_no: 1, label: "Assembly", kind: "assembly", start_time: "08:00", end_time: "08:20" },
      { period_no: 2, label: "Period 1", kind: "class", start_time: "08:20", end_time: "09:05" },
    ];
    expect(validateBellPeriods(validPeriods)).toEqual({ valid: true });

    const overlapping: BellPeriod[] = [
      { period_no: 1, label: "P1", kind: "class", start_time: "08:00", end_time: "09:00" },
      { period_no: 2, label: "P2", kind: "class", start_time: "08:45", end_time: "09:30" },
    ];
    const res = validateBellPeriods(overlapping);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.errors[0]).toContain("overlaps");
    }
  });

  it("detects section, teacher, and case-insensitive room conflicts while ignoring self on move/edit", () => {
    const conflicts = detectClientConflicts(SAMPLE_SLOTS, {
      academic_session_id: SESSION_A,
      section_id: "sec-10a",
      subject_id: "sub-eng",
      staff_id: "staff-1",
      day_of_week: 1,
      period_no: 1,
      room_label: "ROOM 201",
      is_active: true,
    });
    expect(conflicts.map((c) => c.kind).sort()).toEqual(["room", "section", "teacher"]);

    // Editing slot-1 in place should not conflict with itself
    const selfEdit = detectClientConflicts(SAMPLE_SLOTS, {
      ...SAMPLE_SLOTS[0]!,
      subject_id: "sub-phy",
    });
    expect(selfEdit).toEqual([]);
  });

  it("correctly identifies Sundays for substitution date validation", () => {
    expect(isSundayYmd("2026-12-20")).toBe(true); // Sunday
    expect(isSundayYmd("2026-12-21")).toBe(false); // Monday
  });

  it("computes case-insensitive classroom utilization metrics", () => {
    const rooms = computeRoomUtilization(SAMPLE_SLOTS, 40);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.room_label).toBe("Room 201");
    expect(rooms[0]!.total_periods).toBe(2);
    expect(rooms[0]!.unique_sections).toBe(2);
    expect(rooms[0]!.utilization_pct).toBe(5);
  });

  it("returns deterministic subject colour swatches and RFC-4180 escaped CSV", () => {
    expect(subjectPalette("sub-math")).toEqual(subjectPalette("sub-math"));
    const csv = buildCsv(
      ["Day", "Note"],
      [["Monday", 'Room "A", Wing 1']],
    );
    expect(csv).toBe('Day,Note\r\nMonday,"Room ""A"", Wing 1"');
  });
});
