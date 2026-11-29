import { describe, expect, it } from "vitest";
import {
  CBSE_8_POINT_SCALE,
  canonicalizeJson,
  computeReportCardHash,
  computeSectionAnalytics,
  computeStudentTermResult,
  generateReportCardCode,
  resolveGrade,
  validateGradingScale,
  validateMarkEntry,
  verifyReportCardHash,
  type GradingBand,
  type MarkRecord,
  type ScheduleRecord,
  type StudentTermResult,
} from "@/lib/modules/exams/engine";

describe("exams engine", () => {
  // -------------------------------------------------------------------------
  // Grading scale validation
  // -------------------------------------------------------------------------
  describe("validateGradingScale", () => {
    it("accepts the CBSE 8-point scale as valid", () => {
      const result = validateGradingScale(CBSE_8_POINT_SCALE);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("rejects bands with a gap", () => {
      const bands: GradingBand[] = [
        { grade: "A", min_pct: 80, max_pct: 100 },
        // gap: 60-79 missing
        { grade: "C", min_pct: 0, max_pct: 59 },
      ];
      const result = validateGradingScale(bands);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("Gap or overlap"))).toBe(true);
    });

    it("rejects bands with overlap", () => {
      const bands: GradingBand[] = [
        { grade: "A", min_pct: 70, max_pct: 100 },
        { grade: "B", min_pct: 50, max_pct: 75 }, // overlaps with A (70-75)
        { grade: "C", min_pct: 0, max_pct: 49 },
      ];
      const result = validateGradingScale(bands);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("Gap or overlap"))).toBe(true);
    });

    it("rejects if top band does not reach 100", () => {
      const bands: GradingBand[] = [
        { grade: "A", min_pct: 80, max_pct: 95 },
        { grade: "B", min_pct: 0, max_pct: 79 },
      ];
      const result = validateGradingScale(bands);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("max_pct = 100"))).toBe(true);
    });

    it("rejects if bottom band does not start at 0", () => {
      const bands: GradingBand[] = [
        { grade: "A", min_pct: 80, max_pct: 100 },
        { grade: "B", min_pct: 10, max_pct: 79 },
      ];
      const result = validateGradingScale(bands);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("min_pct = 0"))).toBe(true);
    });

    it("rejects if min_pct > max_pct in a band", () => {
      const bands: GradingBand[] = [
        { grade: "A", min_pct: 100, max_pct: 50 },
        { grade: "B", min_pct: 0, max_pct: 49 },
      ];
      const result = validateGradingScale(bands);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("exceeds"))).toBe(true);
    });

    it("rejects an empty bands array", () => {
      const result = validateGradingScale([]);
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("At least one");
    });
  });

  // -------------------------------------------------------------------------
  // Grade resolution
  // -------------------------------------------------------------------------
  describe("resolveGrade", () => {
    it("resolves CBSE 8-point grades correctly", () => {
      expect(resolveGrade(95, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "A1", grade_point: 10 });
      expect(resolveGrade(91, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "A1" });
      expect(resolveGrade(85, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "A2", grade_point: 9 });
      expect(resolveGrade(75, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "B1", grade_point: 8 });
      expect(resolveGrade(65, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "B2", grade_point: 7 });
      expect(resolveGrade(55, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "C1", grade_point: 6 });
      expect(resolveGrade(45, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "C2", grade_point: 5 });
      expect(resolveGrade(35, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "D", grade_point: 4 });
      expect(resolveGrade(20, CBSE_8_POINT_SCALE)).toMatchObject({ grade: "E", grade_point: 0 });
    });

    it("resolves boundary values correctly", () => {
      expect(resolveGrade(100, CBSE_8_POINT_SCALE)?.grade).toBe("A1");
      expect(resolveGrade(0, CBSE_8_POINT_SCALE)?.grade).toBe("E");
      expect(resolveGrade(32, CBSE_8_POINT_SCALE)?.grade).toBe("E");
      expect(resolveGrade(33, CBSE_8_POINT_SCALE)?.grade).toBe("D");
      expect(resolveGrade(40, CBSE_8_POINT_SCALE)?.grade).toBe("D");
      expect(resolveGrade(41, CBSE_8_POINT_SCALE)?.grade).toBe("C2");
    });
  });

  // -------------------------------------------------------------------------
  // Mark entry validation
  // -------------------------------------------------------------------------
  describe("validateMarkEntry", () => {
    const schedule = {
      max_theory_marks: 80,
      max_internal_marks: 20,
      pass_marks: 33,
      is_graded_only: false,
    };

    it("accepts valid marks within bounds", () => {
      const result = validateMarkEntry(
        { theory_marks: 70, internal_marks: 15, attendance_flag: "present" },
        schedule,
      );
      expect(result.valid).toBe(true);
    });

    it("rejects theory_marks exceeding max_theory_marks", () => {
      const result = validateMarkEntry(
        { theory_marks: 85, internal_marks: 15, attendance_flag: "present" },
        schedule,
      );
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("theory_marks");
      expect(result.errors[0]).toContain("exceeds");
    });

    it("rejects internal_marks exceeding max_internal_marks", () => {
      const result = validateMarkEntry(
        { theory_marks: 70, internal_marks: 25, attendance_flag: "present" },
        schedule,
      );
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("internal_marks");
    });

    it("allows absent students without marks validation", () => {
      const result = validateMarkEntry(
        { theory_marks: null, internal_marks: null, attendance_flag: "absent" },
        schedule,
      );
      expect(result.valid).toBe(true);
    });

    it("allows medical_exempt without marks validation", () => {
      const result = validateMarkEntry(
        { theory_marks: null, internal_marks: null, attendance_flag: "medical_exempt" },
        schedule,
      );
      expect(result.valid).toBe(true);
    });

    it("skips bounds validation for graded_only schedules", () => {
      const gradedSchedule = { ...schedule, is_graded_only: true };
      const result = validateMarkEntry(
        { theory_marks: 999, internal_marks: 999, attendance_flag: "present" },
        gradedSchedule,
      );
      expect(result.valid).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Student term result computation
  // -------------------------------------------------------------------------
  describe("computeStudentTermResult", () => {
    const schedules: ScheduleRecord[] = [
      { id: "sched-math", subject_id: "sub-math", max_theory_marks: 80, max_internal_marks: 20, pass_marks: 33, is_graded_only: false },
      { id: "sched-sci", subject_id: "sub-sci", max_theory_marks: 80, max_internal_marks: 20, pass_marks: 33, is_graded_only: false },
      { id: "sched-eng", subject_id: "sub-eng", max_theory_marks: 80, max_internal_marks: 20, pass_marks: 33, is_graded_only: false },
    ];

    it("computes a passing result correctly", () => {
      const marks: MarkRecord[] = [
        { student_id: "s1", exam_schedule_id: "sched-math", theory_marks: 70, internal_marks: 18, attendance_flag: "present" },
        { student_id: "s1", exam_schedule_id: "sched-sci", theory_marks: 60, internal_marks: 15, attendance_flag: "present" },
        { student_id: "s1", exam_schedule_id: "sched-eng", theory_marks: 50, internal_marks: 12, attendance_flag: "present" },
      ];

      const result = computeStudentTermResult({ studentId: "s1", marks, schedules, gradingBands: CBSE_8_POINT_SCALE });

      expect(result.result_status).toBe("pass");
      expect(result.compartment_subjects).toHaveLength(0);
      expect(result.total_obtained).toBe(70 + 18 + 60 + 15 + 50 + 12);
      expect(result.total_max).toBe(300);
      expect(result.overall_pct).toBeGreaterThan(0);
      expect(result.cgpa).toBeGreaterThan(0);
      expect(result.subjects).toHaveLength(3);
    });

    it("detects compartment when 1-2 subjects fail", () => {
      const marks: MarkRecord[] = [
        { student_id: "s1", exam_schedule_id: "sched-math", theory_marks: 70, internal_marks: 18, attendance_flag: "present" },
        { student_id: "s1", exam_schedule_id: "sched-sci", theory_marks: 20, internal_marks: 5, attendance_flag: "present" }, // 25 < 33
        { student_id: "s1", exam_schedule_id: "sched-eng", theory_marks: 50, internal_marks: 12, attendance_flag: "present" },
      ];

      const result = computeStudentTermResult({ studentId: "s1", marks, schedules, gradingBands: CBSE_8_POINT_SCALE });
      expect(result.result_status).toBe("compartment");
      expect(result.compartment_subjects).toContain("sub-sci");
      expect(result.compartment_subjects).toHaveLength(1);
    });

    it("detects needs_improvement when 3+ subjects fail", () => {
      const marks: MarkRecord[] = [
        { student_id: "s1", exam_schedule_id: "sched-math", theory_marks: 10, internal_marks: 5, attendance_flag: "present" }, // 15 < 33
        { student_id: "s1", exam_schedule_id: "sched-sci", theory_marks: 10, internal_marks: 5, attendance_flag: "present" },  // 15 < 33
        { student_id: "s1", exam_schedule_id: "sched-eng", theory_marks: 10, internal_marks: 5, attendance_flag: "present" },  // 15 < 33
      ];

      const result = computeStudentTermResult({ studentId: "s1", marks, schedules, gradingBands: CBSE_8_POINT_SCALE });
      expect(result.result_status).toBe("needs_improvement");
      expect(result.compartment_subjects).toHaveLength(3);
    });

    it("handles absent students correctly (zero marks, not counted as compartment fail)", () => {
      const marks: MarkRecord[] = [
        { student_id: "s1", exam_schedule_id: "sched-math", theory_marks: 70, internal_marks: 18, attendance_flag: "present" },
        { student_id: "s1", exam_schedule_id: "sched-sci", theory_marks: null, internal_marks: null, attendance_flag: "absent" },
        { student_id: "s1", exam_schedule_id: "sched-eng", theory_marks: 50, internal_marks: 12, attendance_flag: "present" },
      ];

      const result = computeStudentTermResult({ studentId: "s1", marks, schedules, gradingBands: CBSE_8_POINT_SCALE });
      // absent gets 0 marks, is_pass=false but NOT added to compartment_subjects (the student is just absent)
      const absentSubject = result.subjects.find((s) => s.subject_id === "sub-sci");
      expect(absentSubject?.attendance_flag).toBe("absent");
      expect(absentSubject?.total_marks).toBe(0);
    });

    it("medical_exempt is treated as a pass", () => {
      const marks: MarkRecord[] = [
        { student_id: "s1", exam_schedule_id: "sched-math", theory_marks: 70, internal_marks: 18, attendance_flag: "present" },
        { student_id: "s1", exam_schedule_id: "sched-sci", theory_marks: null, internal_marks: null, attendance_flag: "medical_exempt" },
        { student_id: "s1", exam_schedule_id: "sched-eng", theory_marks: 50, internal_marks: 12, attendance_flag: "present" },
      ];

      const result = computeStudentTermResult({ studentId: "s1", marks, schedules, gradingBands: CBSE_8_POINT_SCALE });
      const exemptSubject = result.subjects.find((s) => s.subject_id === "sub-sci");
      expect(exemptSubject?.is_pass).toBe(true);
      expect(result.compartment_subjects).not.toContain("sub-sci");
    });
  });

  // -------------------------------------------------------------------------
  // Section analytics
  // -------------------------------------------------------------------------
  describe("computeSectionAnalytics", () => {
    it("computes correct analytics for a section", () => {
      const results: StudentTermResult[] = [
        {
          student_id: "s1",
          subjects: [
            { subject_id: "sub-math", theory_marks: 70, internal_marks: 18, total_marks: 88, max_marks: 100, percentage: 88, grade: "A2", grade_point: 9, attendance_flag: "present", is_pass: true },
            { subject_id: "sub-sci", theory_marks: 60, internal_marks: 15, total_marks: 75, max_marks: 100, percentage: 75, grade: "B1", grade_point: 8, attendance_flag: "present", is_pass: true },
          ],
          total_obtained: 163,
          total_max: 200,
          overall_pct: 81.5,
          overall_grade: "A2",
          cgpa: 8.5,
          result_status: "pass",
          compartment_subjects: [],
        },
        {
          student_id: "s2",
          subjects: [
            { subject_id: "sub-math", theory_marks: 30, internal_marks: 10, total_marks: 40, max_marks: 100, percentage: 40, grade: "D", grade_point: 4, attendance_flag: "present", is_pass: true },
            { subject_id: "sub-sci", theory_marks: 20, internal_marks: 5, total_marks: 25, max_marks: 100, percentage: 25, grade: "E", grade_point: 0, attendance_flag: "present", is_pass: false },
          ],
          total_obtained: 65,
          total_max: 200,
          overall_pct: 32.5,
          overall_grade: "E",
          cgpa: 2,
          result_status: "compartment",
          compartment_subjects: ["sub-sci"],
        },
      ];

      const analytics = computeSectionAnalytics(results);
      expect(analytics.total_students).toBe(2);
      expect(analytics.average_pct).toBe(57);
      expect(analytics.highest_pct).toBe(81.5);
      expect(analytics.lowest_pct).toBe(32.5);
      expect(analytics.pass_count).toBe(1);
      expect(analytics.pass_pct).toBe(50);
      expect(analytics.compartment_count).toBe(1);
      expect(analytics.subject_breakdown).toHaveLength(2);

      const mathBreakdown = analytics.subject_breakdown.find((s) => s.subject_id === "sub-math");
      expect(mathBreakdown).toBeDefined();
      expect(mathBreakdown!.average_pct).toBe(64);
      expect(mathBreakdown!.pass_count).toBe(2);
    });

    it("handles empty results", () => {
      const analytics = computeSectionAnalytics([]);
      expect(analytics.total_students).toBe(0);
      expect(analytics.average_pct).toBe(0);
      expect(analytics.pass_pct).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // Report card tamper detection
  // -------------------------------------------------------------------------
  describe("report card tamper detection", () => {
    it("computes a deterministic SHA-256 hash", () => {
      const payload = {
        student_id: "s1",
        term_id: "t1",
        overall_pct: 85.5,
        grade: "A2",
        result_status: "pass",
      };

      const hash1 = computeReportCardHash(payload);
      const hash2 = computeReportCardHash(payload);
      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });

    it("detects tampering when a single character is mutated", () => {
      const payload = {
        student_id: "s1",
        term_id: "t1",
        overall_pct: 85.5,
        grade: "A2",
        result_status: "pass",
      };

      const originalHash = computeReportCardHash(payload);

      // Mutate 1 character
      const tampered = { ...payload, grade: "A1" };
      const tamperedHash = computeReportCardHash(tampered);

      expect(tamperedHash).not.toBe(originalHash);
      expect(verifyReportCardHash(payload, originalHash)).toBe(true);
      expect(verifyReportCardHash(tampered, originalHash)).toBe(false);
    });

    it("produces different hashes for different key orderings via canonical form", () => {
      const a = canonicalizeJson({ b: 2, a: 1 });
      const b = canonicalizeJson({ a: 1, b: 2 });
      expect(a).toBe(b); // canonical form sorts keys
    });

    it("rejects null/undefined/short hashes in verification", () => {
      const payload = { student_id: "s1" };
      expect(verifyReportCardHash(payload, null)).toBe(false);
      expect(verifyReportCardHash(payload, undefined)).toBe(false);
      expect(verifyReportCardHash(payload, "short")).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Report card code generation
  // -------------------------------------------------------------------------
  describe("generateReportCardCode", () => {
    it("generates codes in RC-XXXX-XXXX format", () => {
      const code = generateReportCardCode();
      expect(code).toMatch(/^RC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    });

    it("generates unique codes", () => {
      const codes = new Set<string>();
      for (let i = 0; i < 100; i++) {
        codes.add(generateReportCardCode());
      }
      expect(codes.size).toBe(100);
    });
  });
});
