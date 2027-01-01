import { describe, expect, it } from "vitest";
import { confirmable, describeAdmit, describeAllocate, describeEvaluate, describePopulate } from "../../app/admin/(console)/exams/_lib/registration";

describe("exam registration step messages", () => {
  it("reports populate counts", () => {
    expect(describePopulate({ registered: 9, already_registered: 0, skipped: [] })).toBe("9 students registered.");
    expect(describePopulate({ registered: 1, already_registered: 2, skipped: [{}] })).toBe("1 student registered, 2 already registered, 1 skipped.");
  });
  it("reports eligibility and points to the confirm step", () => {
    const m = describeEvaluate({ eligible: 8, excepted: 1, ineligible: 2 });
    expect(m).toContain("8 eligible");
    expect(m).toContain("1 allowed by exception");
    expect(m).toContain("2 not eligible");
    expect(m).toContain("confirm");
  });
  it("does not call an all-skipped admit run a success", () => {
    const r = describeAdmit({ skipped: [{ reason: "registration is not confirmed" }, { reason: "registration is not confirmed" }] });
    expect(r.ok).toBe(false);
    expect(r.message).toContain("No admit cards were generated");
    expect(r.message).toContain("2 skipped (registration is not confirmed)");
  });
  it("accepts a clean admit run", () => {
    expect(describeAdmit({ generated: [{}, {}], skipped: [] }).ok).toBe(true);
  });
  it("confirms only evaluated, unconfirmed candidates", () => {
    const rows = [
      { id: "1", status: "registered", eligibility_status: "eligible" },
      { id: "2", status: "registered", eligibility_status: "ineligible" },
      { id: "3", status: "registered", eligibility_status: "unevaluated" },
      { id: "4", status: "confirmed", eligibility_status: "eligible" },
      { id: "5", status: "registered", eligibility_status: "excepted" },
    ];
    expect(confirmable(rows).map((r) => r.id)).toEqual(["1", "5"]);
  });
});

describe("describeAllocate", () => {
  it("reports who was added and who was left out, with plain reasons", () => {
    const r = describeAllocate({ status: "applied", allocated: 7, already_allocated: 1, conflicts: [], excluded: [{ student_id: "a", reason: "registration_registered" }, { student_id: "b", reason: "registration_registered" }, { student_id: "c", reason: "subject_not_registered" }] });
    expect(r.ok).toBe(true);
    expect(r.message).toContain("7 candidates added");
    expect(r.message).toContain("1 already in it");
    expect(r.message).toContain("2 registration not confirmed yet");
    expect(r.message).toContain("1 not registered for this subject");
  });
  it("is a failure, with the next step, when nobody could be added", () => {
    const r = describeAllocate({ status: "applied", allocated: 0, already_allocated: 0, conflicts: [], excluded: [{ reason: "not_registered" }] });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/confirm them first/);
  });
  it("is a failure when students clash with another exam", () => {
    const r = describeAllocate({ status: "rejected", allocated: 0, conflicts: [{ student_id: "a" }, { student_id: "b" }] });
    expect(r.ok).toBe(false);
    expect(r.message).toContain("2 students have another exam at the same time");
  });
});
