import { describe, expect, it } from "vitest";
import {
  buildExamCsv,
  computePassRate,
  generateIdempotencyKey,
  groupSchedulesByDate,
  validateScheduleMarks,
  type ExamSchedule,
} from "../app/admin/(console)/exams/_lib/api";

describe("M9 Examinations Frontend Helpers", () => {
  it("validates schedule marks bounds and pass threshold", () => {
    expect(validateScheduleMarks(80, 20, 33)).toEqual({ valid: true });
    expect(validateScheduleMarks(-1, 20, 10).valid).toBe(false);
    expect(validateScheduleMarks(0, 0, 0).valid).toBe(false);
    expect(validateScheduleMarks(40, 10, 55).valid).toBe(false);
  });

  it("computes pass rate excluding absent and medical_exempt students from appeared count", () => {
    const res = computePassRate(
      [
        { theory_marks: 60, internal_marks: 15, attendance_flag: "present" },
        { theory_marks: 20, internal_marks: 10, attendance_flag: "present" },
        { theory_marks: 40, internal_marks: 10, attendance_flag: "present" },
        { theory_marks: null, internal_marks: null, attendance_flag: "absent" },
        { theory_marks: null, internal_marks: null, attendance_flag: "medical_exempt" },
      ],
      33,
    );
    expect(res).toEqual({
      appeared: 3,
      passed: 2,
      failed: 1,
      absent: 1,
      passPct: 66.7,
    });
  });

  it("groups schedules chronologically by exam_date and sorts start_time within each date", () => {
    const sample: ExamSchedule[] = [
      {
        id: "s3",
        exam_term_id: "t1",
        class_id: "c1",
        subject_id: "sub3",
        exam_date: null,
        start_time: null,
        duration_minutes: 90,
        max_theory_marks: 80,
        max_internal_marks: 20,
        pass_marks: 33,
        is_graded_only: false,
      },
      {
        id: "s2",
        exam_term_id: "t1",
        class_id: "c1",
        subject_id: "sub2",
        exam_date: "2026-03-10",
        start_time: "13:30:00",
        duration_minutes: 120,
        max_theory_marks: 80,
        max_internal_marks: 20,
        pass_marks: 33,
        is_graded_only: false,
      },
      {
        id: "s1",
        exam_term_id: "t1",
        class_id: "c1",
        subject_id: "sub1",
        exam_date: "2026-03-10",
        start_time: "09:00:00",
        duration_minutes: 180,
        max_theory_marks: 80,
        max_internal_marks: 20,
        pass_marks: 33,
        is_graded_only: false,
      },
    ];

    const grouped = groupSchedulesByDate(sample);
    expect(grouped.map((g) => g.date)).toEqual(["2026-03-10", "Unscheduled"]);
    expect(grouped[0]?.items.map((i) => i.id)).toEqual(["s1", "s2"]);
  });

  it("generates idempotency keys within the 8-128 character backend constraint", () => {
    const key = generateIdempotencyKey("m9-marks");
    expect(key.startsWith("m9-marks-")).toBe(true);
    expect(key.length).toBeGreaterThanOrEqual(16);
    expect(key.length).toBeLessThanOrEqual(120);
  });

  it("builds RFC-4180 escaped CSV exports", () => {
    const csv = buildExamCsv(
      ["Student", "Remarks"],
      [['Aarav "A" Sharma', "Good, steady progress"]],
    );
    expect(csv).toBe('Student,Remarks\r\n"Aarav ""A"" Sharma","Good, steady progress"');
  });
});
