import { describe, expect, it } from "vitest";
import {
  buildCsv,
  buildMonthlyCalendarGrid,
  computeRollCallStats,
  isFutureIstDate,
  validateOverrideReason,
} from "../app/admin/(console)/attendance/_lib/api";

describe("M8 Attendance Frontend Helpers", () => {
  it("computes roll-call stats matching the M8 SQL formula (excused excluded, half_day = 0.5)", () => {
    const stats = computeRollCallStats([
      "present",
      "present",
      "late",
      "half_day",
      "absent",
      "excused",
      null,
    ]);
    expect(stats.total).toBe(7);
    expect(stats.marked).toBe(6);
    expect(stats.unmarked).toBe(1);
    expect(stats.present).toBe(2);
    expect(stats.late).toBe(1);
    expect(stats.half_day).toBe(1);
    expect(stats.absent).toBe(1);
    expect(stats.excused).toBe(1);
    // (2 + 1 + 0.5) / (2 + 1 + 1 + 1) = 3.5 / 5 = 70%
    expect(stats.attendancePct).toBe(70);
  });

  it("blocks future IST dates and allows today or past dates", () => {
    const fixedNow = new Date("2026-12-22T10:00:00Z"); // 2026-12-22 IST
    expect(isFutureIstDate("2026-12-23", fixedNow)).toBe(true);
    expect(isFutureIstDate("2026-12-22", fixedNow)).toBe(false);
    expect(isFutureIstDate("2026-12-21", fixedNow)).toBe(false);
  });

  it("enforces mandatory override reason of at least 5 trimmed characters for locked sessions", () => {
    expect(validateOverrideReason("   ").valid).toBe(false);
    expect(validateOverrideReason("fix").valid).toBe(false);
    expect(validateOverrideReason("Late medical certificate verified").valid).toBe(true);
  });

  it("builds a complete 7-column monthly calendar grid with attached daily records", () => {
    const cells = buildMonthlyCalendarGrid("2026-12", [
      { date: "2026-12-01", status: "present", arrival_time: "08:05", remarks: null },
      { date: "2026-12-15", status: "late", arrival_time: "09:20", remarks: "Bus delay" },
    ]);
    expect(cells.length % 7).toBe(0);
    const dec1 = cells.find((c) => c.date === "2026-12-01");
    const dec15 = cells.find((c) => c.date === "2026-12-15");
    expect(dec1?.record?.status).toBe("present");
    expect(dec15?.record?.remarks).toBe("Bus delay");
  });

  it("builds RFC-4180 escaped CSV output", () => {
    const csv = buildCsv(["Student", "Remarks"], [["Aarav", 'Medical, "approved"']]);
    expect(csv).toBe('Student,Remarks\r\nAarav,"Medical, ""approved"""');
  });
});
