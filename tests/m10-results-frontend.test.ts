import { describe, expect, it } from "vitest";
import {
  buildResultsCsv,
  computeClassAnalytics,
  formatResultStatusLabel,
  generateResultIdempotencyKey,
  validateGradingBands,
} from "../app/admin/(console)/results/_lib/api";

describe("M10 Results & Report Cards Frontend Helpers", () => {
  it("validates non-overlapping grading bands and rejects overlaps or invalid ranges", () => {
    const valid = validateGradingBands([
      { grade: "A1", min_pct: 91, max_pct: 100, grade_point: 10 },
      { grade: "A2", min_pct: 81, max_pct: 90.99, grade_point: 9 },
      { grade: "B1", min_pct: 0, max_pct: 80.99, grade_point: 8 },
    ]);
    expect(valid.valid).toBe(true);

    const overlapping = validateGradingBands([
      { grade: "A1", min_pct: 85, max_pct: 100 },
      { grade: "A2", min_pct: 80, max_pct: 90 },
    ]);
    expect(overlapping.valid).toBe(false);

    const empty = validateGradingBands([]);
    expect(empty.valid).toBe(false);
  });

  it("computes pass rate, average, grade distribution, and tie-aware merit ranks", () => {
    const summary = computeClassAnalytics([
      { student_id: "s1", student_name: "Aarav", overall_pct: 94.5, overall_grade: "A1", result_status: "pass" },
      { student_id: "s2", student_name: "Diya", overall_pct: 94.5, overall_grade: "A1", result_status: "pass" },
      { student_id: "s3", student_name: "Kabir", overall_pct: 82, overall_grade: "A2", result_status: "pass" },
      { student_id: "s4", student_name: "Meera", overall_pct: 38, overall_grade: "E", result_status: "compartment" },
      { student_id: "s5", student_name: "Rohan", overall_pct: null, overall_grade: null, result_status: "withheld" },
    ]);

    expect(summary.total).toBe(5);
    expect(summary.passed).toBe(3);
    expect(summary.compartment).toBe(1);
    expect(summary.incompleteOrWithheld).toBe(1);
    expect(summary.passPct).toBe(60);
    expect(summary.highestPct).toBe(94.5);
    expect(summary.meritList.map((m) => ({ id: m.student_id, rank: m.rank }))).toEqual([
      { id: "s1", rank: 1 },
      { id: "s2", rank: 1 },
      { id: "s3", rank: 3 },
    ]);
  });

  it("maps result statuses to user-friendly labels and badge tones", () => {
    expect(formatResultStatusLabel("pass")).toEqual({ label: "Pass", tone: "emerald" });
    expect(formatResultStatusLabel("compartment")).toEqual({ label: "Compartment", tone: "amber" });
    expect(formatResultStatusLabel("withheld")).toEqual({ label: "Withheld", tone: "rose" });
    expect(formatResultStatusLabel("needs_improvement")).toEqual({
      label: "Needs Improvement",
      tone: "amber",
    });
  });

  it("generates idempotency keys within backend length bounds (4-160 chars)", () => {
    const key = generateResultIdempotencyKey("m10-batch");
    expect(key.startsWith("m10-batch-")).toBe(true);
    expect(key.length).toBeGreaterThanOrEqual(16);
    expect(key.length).toBeLessThanOrEqual(150);
  });

  it("escapes CSV cells per RFC 4180", () => {
    const csv = buildResultsCsv(
      ["Rank", "Student", "Remarks"],
      [[1, 'Ananya "A" Verma', "Excellent, consistent performer"]],
    );
    expect(csv).toBe('Rank,Student,Remarks\r\n1,"Ananya ""A"" Verma","Excellent, consistent performer"');
  });
});
