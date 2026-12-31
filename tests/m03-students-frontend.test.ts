import { describe, expect, it } from "vitest";
import {
  buildStudentFilterQuery,
  formatApiError,
  formatDateShort,
  formatStudentInitials,
  validatePromotionDecisions,
  validateStudentPayload,
} from "../app/admin/(console)/students/_lib/api";

describe("M3 Student Information Frontend — Validators & Utilities", () => {
  it("validates admission number, PEN (11 digits), and DPDP APAAR rules", () => {
    expect(
      validateStudentPayload({
        admission_no: "2026/001",
        full_name: "Aarav Sharma",
        pen_number: "12345678901",
        apaar_status: "verified",
        apaar_id: "123456789012",
        isCreate: true,
      }),
    ).toBeNull();

    // Missing admission_no on create
    expect(
      validateStudentPayload({
        admission_no: "",
        full_name: "Aarav Sharma",
        apaar_status: "not_attempted",
        isCreate: true,
      }),
    ).toMatch(/Admission number is required/i);

    // Invalid PEN length
    expect(
      validateStudentPayload({
        full_name: "Aarav Sharma",
        pen_number: "12345",
        apaar_status: "not_attempted",
      }),
    ).toMatch(/11 digits/i);

    // APAAR ID rejected when status is not generated/verified
    expect(
      validateStudentPayload({
        full_name: "Aarav Sharma",
        apaar_status: "consented",
        apaar_id: "123456789012",
      }),
    ).toMatch(/Generated or Verified/i);

    // APAAR ID must be 12 digits
    expect(
      validateStudentPayload({
        full_name: "Aarav Sharma",
        apaar_status: "generated",
        apaar_id: "12345",
      }),
    ).toMatch(/12 digits/i);
  });

  it("builds verified student filter query strings cleanly", () => {
    expect(buildStudentFilterQuery({})).toBe("");
    const qs = buildStudentFilterQuery({
      academic_session_id: "sess-1",
      class_id: "cls-1",
      section_id: "sec-1",
      status: "active",
      apaar_status: "verified",
      q: "  Aarav  ",
      limit: 50,
      offset: 100,
    });
    expect(qs).toContain("academic_session_id=sess-1");
    expect(qs).toContain("class_id=cls-1");
    expect(qs).toContain("section_id=sec-1");
    expect(qs).toContain("status=active");
    expect(qs).toContain("apaar_status=verified");
    expect(qs).toContain("q=Aarav");
    expect(qs).toContain("limit=50");
    expect(qs).toContain("offset=100");
  });

  it("enforces promotion decision contract rules", () => {
    expect(validatePromotionDecisions([])).toMatch(/at least one student/i);

    expect(
      validatePromotionDecisions([
        { student_id: "s1", action: "promote", target_class_id: "c2" },
      ]),
    ).toMatch(/target class and target section/i);

    expect(
      validatePromotionDecisions([
        { student_id: "s1", action: "graduate", target_class_id: "c2" },
      ]),
    ).toMatch(/must not specify/i);

    expect(
      validatePromotionDecisions([
        { student_id: "s1", action: "promote", target_class_id: "c2", target_section_id: "sec2" },
        { student_id: "s2", action: "detain", target_class_id: "c1", target_section_id: "sec1" },
        { student_id: "s3", action: "graduate" },
      ]),
    ).toBeNull();
  });

  it("formats API errors, initials, and dates gracefully", () => {
    expect(formatApiError({ error: "section_full" })).toMatch(/maximum capacity/i);
    expect(
      formatApiError({ issues: [{ path: "student.pen_number", message: "PEN is 11 digits" }] }),
    ).toBe("pen number: PEN is 11 digits");

    expect(formatStudentInitials("Aarav Kumar Sharma")).toBe("AS");
    expect(formatStudentInitials("Diya")).toBe("DI");
    expect(formatStudentInitials("   ")).toBe("ST");

    expect(formatDateShort(null)).toBe("—");
    expect(formatDateShort("not-a-date")).toBe("not-a-date");
  });
});
