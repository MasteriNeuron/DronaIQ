import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FamilyAttendanceRing,
  FamilyPermissionGrid,
  FamilySectionNav,
  initialsFor,
} from "@/components/family/FamilyVisuals";
import type { Child } from "@/components/family/types";

const sampleChild: Child = {
  student_id: "11111111-1111-4111-8111-111111111111",
  full_name: "Ananya Verma",
  admission_no: "ADM-2026-042",
  class_label: "8",
  section: "B",
  relationship: "Mother",
  is_primary: true,
  campus_id: "c1",
  campus_name: "Main Campus",
  access: {
    basic: true,
    attendance: true,
    timetable: true,
    homework: true,
    results: true,
    report_cards: true,
    fees: true,
    transport: false,
    communications: true,
  },
};

describe("M19 Parent & Student Portals premium frontend visuals", () => {
  it("computes clean avatar initials for single and multi-word student names", () => {
    expect(initialsFor("Ananya Verma")).toBe("AV");
    expect(initialsFor("Aarav Pratap Singh")).toBe("AS");
    expect(initialsFor("Kabir")).toBe("KA");
    expect(initialsFor("   ")).toBe("ST");
  });

  it("renders FamilyAttendanceRing with real percentages and zero inline styles", () => {
    const html = renderToStaticMarkup(
      h(FamilyAttendanceRing, { pct: 92.4, present: 23, absent: 1, late: 1, excused: 0 }),
    );
    expect(html).toContain("92%");
    expect(html).toContain("Present");
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("handles null attendance percentage gracefully without NaN", () => {
    const html = renderToStaticMarkup(
      h(FamilyAttendanceRing, { pct: null, present: 0, absent: 0, late: 0, excused: 0 }),
    );
    expect(html).toContain("—");
    expect(html).not.toContain("NaN");
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("renders Module 4 guardian permission categories accurately", () => {
    const html = renderToStaticMarkup(h(FamilyPermissionGrid, { child: sampleChild }));
    expect(html).toContain("Attendance");
    expect(html).toContain("Granted");
    expect(html).toContain("Transport");
    expect(html).toContain("Restricted");
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("scopes FamilySectionNav links cleanly between parent and student roles", () => {
    const parentHtml = renderToStaticMarkup(
      h(FamilySectionNav, { role: "parent", activeSection: "overview", childId: sampleChild.student_id }),
    );
    const studentHtml = renderToStaticMarkup(
      h(FamilySectionNav, { role: "student", activeSection: "timetable", childId: sampleChild.student_id }),
    );
    expect(parentHtml).toContain("/portal/parent/fees");
    expect(parentHtml).toContain("/portal/parent/transport");
    expect(studentHtml).not.toContain("/portal/parent/fees");
    expect(studentHtml).toContain("/portal/student/timetable");
    expect(parentHtml).not.toMatch(/\sstyle=/);
    expect(studentHtml).not.toMatch(/\sstyle=/);
  });
});
