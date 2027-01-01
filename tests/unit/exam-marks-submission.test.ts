import { describe, expect, it } from "vitest";
import { describeMarksSubmission } from "../../app/admin/(console)/exams/_lib/submission";

const name = (id: string) => (id === "s1" ? "Aarav Sharma" : `Student ${id}`);

describe("marks submission outcome", () => {
  it("treats a 200 reply with status rejected as a failure and names the student", () => {
    const r = describeMarksSubmission(
      { status: "rejected", applied: 0, errors: [{ row: 1, student_id: "s1", message: "marks must be between 0 and the configured maximum" }] },
      name,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toContain("Marks were not saved.");
      expect(r.message).toContain("Aarav Sharma: marks must be between");
    }
  });
  it("shortens a long error list", () => {
    const errors = Array.from({ length: 5 }, (_, i) => ({ row: i + 1, message: "bad" }));
    const r = describeMarksSubmission({ status: "rejected", errors }, name);
    expect(!r.ok && r.message).toContain("(and 2 more)");
  });
  it("accepts an applied submission", () => {
    expect(describeMarksSubmission({ status: "applied", applied: 3, errors: [] }, name)).toEqual({ ok: true, applied: 3 });
  });
});
