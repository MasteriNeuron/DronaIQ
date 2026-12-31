import { describe, expect, it } from "vitest";
import {
  buildM6Csv,
  detectDelayedPlans,
  getWeekDates,
  groupPlansByMonth,
  validateLessonPlanDecision,
  validateLessonPlanInput,
  type LessonPlanRow,
} from "../app/admin/(console)/curriculum/_lib/api";

const SAMPLE_PLANS: LessonPlanRow[] = [
  {
    id: "p1",
    section_id: "sec1",
    subject_id: "sub1",
    section: "Class 10 A",
    subject: "Mathematics",
    teacher: "Anita Sharma",
    plan_date: "2026-12-20",
    period_no: 2,
    title: "Quadratic Formula",
    objectives: "Derive and apply quadratic formula",
    activities: "Group problem solving",
    resources: "NCERT Ch.4",
    homework_note: "Ex 4.3 Q1-Q5",
    status: "submitted",
    version: 1,
    submitted_at: "2026-12-19T10:00:00Z",
    reviewed_at: null,
    review_note: null,
    updated_at: "2026-12-19T10:00:00Z",
  },
  {
    id: "p2",
    section_id: "sec1",
    subject_id: "sub1",
    section: "Class 10 A",
    subject: "Mathematics",
    teacher: "Anita Sharma",
    plan_date: "2026-12-23",
    period_no: 3,
    title: "Nature of Roots",
    objectives: "Classify roots using discriminant",
    activities: null,
    resources: null,
    homework_note: null,
    status: "returned",
    version: 2,
    submitted_at: "2026-12-18T10:00:00Z",
    reviewed_at: "2026-12-19T12:00:00Z",
    review_note: "Add remediation worksheet",
    updated_at: "2026-12-19T12:00:00Z",
  },
  {
    id: "p3",
    section_id: "sec1",
    subject_id: "sub1",
    section: "Class 10 A",
    subject: "Mathematics",
    teacher: "Anita Sharma",
    plan_date: "2026-11-15",
    period_no: 1,
    title: "Linear Equations",
    objectives: "Solve two-variable systems",
    activities: null,
    resources: null,
    homework_note: null,
    status: "approved",
    version: 2,
    submitted_at: "2026-11-10T10:00:00Z",
    reviewed_at: "2026-11-11T10:00:00Z",
    review_note: "Approved",
    updated_at: "2026-11-11T10:00:00Z",
  },
];

describe("M6 Curriculum & Lesson Planning frontend helpers", () => {
  it("computes Monday–Sunday week dates for any anchor date", () => {
    const week = getWeekDates("2026-12-22"); // Tuesday
    expect(week).toHaveLength(7);
    expect(week[0]).toBe("2026-12-21");
    expect(week[6]).toBe("2026-12-27");
  });

  it("validates lesson plan inputs against M20 schema constraints", () => {
    expect(
      validateLessonPlanInput({
        section_id: "sec1",
        subject_id: "sub1",
        plan_date: "2026-12-22",
        period_no: 4,
        title: "Trigonometry Ratios",
        objectives: "Compute sin, cos, and tan for right triangles",
      }),
    ).toBeNull();

    expect(
      validateLessonPlanInput({
        section_id: "sec1",
        subject_id: "sub1",
        plan_date: "2026-12-22",
        period_no: 15,
        title: "Trigonometry",
        objectives: "Valid objective",
      }),
    ).toMatch(/between 1 and 12/);

    expect(
      validateLessonPlanInput({
        section_id: "sec1",
        subject_id: "sub1",
        plan_date: "2026-12-22",
        period_no: 1,
        title: "Hi",
        objectives: "Valid objective",
      }),
    ).toMatch(/3–200/);
  });

  it("requires a review note when returning a lesson plan", () => {
    expect(validateLessonPlanDecision("approved", "")).toBeNull();
    expect(validateLessonPlanDecision("returned", "ok")).toMatch(/at least 3 characters/);
    expect(validateLessonPlanDecision("returned", "Add formative check")).toBeNull();
  });

  it("detects overdue submitted plans and unresubmitted returned plans", () => {
    const alerts = detectDelayedPlans(SAMPLE_PLANS, "2026-12-22");
    expect(alerts).toHaveLength(2);
    expect(alerts[0]?.plan.id).toBe("p1");
    expect(alerts[0]?.severity).toBe("priority");
    expect(alerts[1]?.plan.id).toBe("p2");
    expect(alerts[1]?.severity).toBe("warn");
  });

  it("groups lesson plans accurately by month", () => {
    const grouped = groupPlansByMonth(SAMPLE_PLANS);
    expect(grouped).toEqual([
      { month: "2026-11", total: 1, approved: 1, submitted: 0, returned: 0, draft: 0 },
      { month: "2026-12", total: 2, approved: 0, submitted: 1, returned: 1, draft: 0 },
    ]);
  });

  it("escapes CSV export cells cleanly", () => {
    const csv = buildM6Csv(["Title", "Note"], [['Ch 4, "Quadratics"', "Reviewed"]]);
    expect(csv).toBe('Title,Note\n"Ch 4, ""Quadratics""",Reviewed');
  });
});
