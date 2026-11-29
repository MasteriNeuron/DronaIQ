import { describe, expect, it } from "vitest";
import {
  calculateWorkingDaysRange,
  detectEventConflicts,
  evaluateDayStatus,
  generateIcsFeed,
  seedIndianNationalHolidays,
  type CalendarEventRecord,
  type CalendarPolicy,
} from "@/lib/modules/calendar/engine";

const DEFAULT_POLICY: CalendarPolicy = {
  academic_year_label: "2026-27",
  weekly_off_days: [0], // Sunday
  off_saturdays: [2, 4], // 2nd and 4th Saturdays
};

describe("calendar engine", () => {
  it("evaluates 1st/3rd Saturdays as working days and 2nd/4th Saturdays as weekly off", () => {
    // August 2026: Aug 1 is Saturday (1st), Aug 8 is 2nd Sat, Aug 15 is 3rd Sat, Aug 22 is 4th Sat, Aug 29 is 5th Sat
    expect(evaluateDayStatus("2026-08-01", DEFAULT_POLICY, []).is_working_day).toBe(true);
    expect(evaluateDayStatus("2026-08-08", DEFAULT_POLICY, []).status).toBe("weekly_off");
    expect(evaluateDayStatus("2026-08-15", DEFAULT_POLICY, []).is_working_day).toBe(true);
    expect(evaluateDayStatus("2026-08-22", DEFAULT_POLICY, []).status).toBe("weekly_off");
    expect(evaluateDayStatus("2026-08-29", DEFAULT_POLICY, []).is_working_day).toBe(true);
    // Aug 2 is Sunday
    expect(evaluateDayStatus("2026-08-02", DEFAULT_POLICY, []).status).toBe("weekly_off");
  });

  it("gives working_saturday override precedence over 2nd/4th Saturday off", () => {
    const events: CalendarEventRecord[] = [
      {
        id: "evt-1",
        academic_year_label: "2026-27",
        title: "Science Exhibition Working Saturday",
        event_type: "working_saturday",
        starts_on: "2026-08-08",
        ends_on: "2026-08-08",
        is_school_closed: false,
        audience: "all",
      },
    ];

    const res = evaluateDayStatus("2026-08-08", DEFAULT_POLICY, events);
    expect(res.status).toBe("working_day");
    expect(res.is_working_day).toBe(true);
    expect(res.reason).toContain("Working Saturday override");
  });

  it("calculates multi-day working-day range with holidays, half-days, and weekly offs", () => {
    const events: CalendarEventRecord[] = [
      {
        id: "hol-1",
        academic_year_label: "2026-27",
        title: "Independence Day",
        event_type: "holiday",
        starts_on: "2026-08-15",
        ends_on: "2026-08-15",
        is_school_closed: true,
        audience: "all",
      },
      {
        id: "half-1",
        academic_year_label: "2026-27",
        title: "PTM Half Day",
        event_type: "half_day",
        starts_on: "2026-08-14",
        ends_on: "2026-08-14",
        is_school_closed: false,
        audience: "parents",
      },
    ];

    // Aug 10 (Mon) to Aug 16 (Sun) = 7 days
    // Mon 10, Tue 11, Wed 12, Thu 13, Fri 14 (half_day) = 5 working days
    // Sat 15 = closed (Independence Day), Sun 16 = weekly_off
    const summary = calculateWorkingDaysRange("2026-08-10", "2026-08-16", DEFAULT_POLICY, events);
    expect(summary.total_days).toBe(7);
    expect(summary.working_days).toBe(5);
    expect(summary.closed_days).toBe(1);
    expect(summary.weekly_off_days).toBe(1);
    expect(summary.half_days).toBe(1);
    expect(summary.holidays).toHaveLength(1);
    expect(summary.holidays[0]?.title).toBe("Independence Day");
  });

  it("warns when an exam or PTM overlaps a school-closed event", () => {
    const existing: CalendarEventRecord[] = [
      {
        id: "vac-1",
        academic_year_label: "2026-27",
        title: "Diwali Break",
        event_type: "vacation",
        starts_on: "2026-10-18",
        ends_on: "2026-10-22",
        is_school_closed: true,
        audience: "all",
      },
    ];

    const examWarnings = detectEventConflicts(
      { event_type: "exam", starts_on: "2026-10-20", ends_on: "2026-10-25" },
      existing,
    );
    expect(examWarnings).toHaveLength(1);
    expect(examWarnings[0]?.overlap_start).toBe("2026-10-20");
    expect(examWarnings[0]?.overlap_end).toBe("2026-10-22");

    const regularEventWarnings = detectEventConflicts(
      { event_type: "event", starts_on: "2026-10-20", ends_on: "2026-10-21" },
      existing,
    );
    expect(regularEventWarnings).toHaveLength(0);
  });

  it("seeds standard Indian national holidays for an academic year", () => {
    const holidays = seedIndianNationalHolidays("2026-27");
    const titles = holidays.map((h) => h.title);
    expect(titles).toContain("Independence Day");
    expect(titles).toContain("Gandhi Jayanti");
    expect(titles).toContain("Republic Day");

    const repDay = holidays.find((h) => h.title === "Republic Day");
    expect(repDay?.starts_on).toBe("2027-01-26");
    expect(repDay?.is_school_closed).toBe(true);
  });

  it("generates valid RFC 5545 .ics output with CRLF line endings and escaped text", () => {
    const ics = generateIcsFeed("DronaIQ, Academy", [
      {
        id: "evt-ics-1",
        academic_year_label: "2026-27",
        title: "Mid-Term Exam; Class 10, 12",
        description: "Line 1\nLine 2",
        event_type: "exam",
        starts_on: "2026-09-10",
        ends_on: "2026-09-12",
        is_school_closed: false,
        audience: "students",
      },
    ]);

    expect(ics).toContain("\r\n");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("X-WR-CALNAME:DronaIQ\\, Academy Academic Calendar\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20260910\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20260913\r\n");
    expect(ics).toContain("SUMMARY:Mid-Term Exam\\; Class 10\\, 12\r\n");
    expect(ics).toContain("DESCRIPTION:Line 1\\nLine 2\r\n");
  });
});
