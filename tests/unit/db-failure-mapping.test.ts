import { describe, expect, it } from "vitest";
import { ApiError, dbFailure } from "@/lib/api/errors";

describe("dbFailure", () => {
  it("turns a maker-checker refusal into a 403, not a 500", () => {
    const e = dbFailure({ code: "42501", message: "whoever prepared a payroll cannot approve it" }, "payroll") as ApiError;
    expect(e.status).toBe(403);
    expect(e.message).toMatch(/cannot approve/);
  });
  it("maps duplicates to 409 and check violations to 422", () => {
    expect((dbFailure({ code: "23505", message: "dup" }, "x") as ApiError).status).toBe(409);
    expect((dbFailure({ code: "23514", message: "bad" }, "x") as ApiError).status).toBe(422);
  });
  it("keeps unknown failures as a generic 500 in production", () => {
    const e = dbFailure({ code: "XX000", message: "secret detail" }, "x") as ApiError;
    expect(e.status).toBe(500);
    expect(e.message).not.toMatch(/secret/);
  });
});

describe("dbFailure with our own rule codes", () => {
  it("turns a locked-marks rule (P0414) into a 409 carrying the readable message", () => {
    const e = dbFailure({ code: "P0414", message: "marks are locked at level marks_submission" }, "exams.marks") as ApiError;
    expect(e.status).toBe(409);
    expect(e.code).toBe("session_locked");
    expect(e.message).toMatch(/locked/);
  });
});
