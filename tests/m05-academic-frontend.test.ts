import { describe, expect, it } from "vitest";
import {
  buildCsv,
  isValidAcademicCode,
  masteryBandColor,
  parseDescriptorLevels,
  validateSessionInput,
  validateTeacherAssignmentInput,
} from "../app/admin/(console)/academics/_lib/api";

describe("M5 Academic Management frontend helpers", () => {
  it("validates academic session names and date ranges", () => {
    expect(validateSessionInput({ name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).toBeNull();
    expect(validateSessionInput({ name: "26", starts_on: "2026-04-01", ends_on: "2027-03-31" })).toMatch(/3–40/);
    expect(validateSessionInput({ name: "2026-27", starts_on: "2027-04-01", ends_on: "2026-03-31" })).toMatch(/after start/);
  });

  it("validates academic class and subject codes", () => {
    expect(isValidAcademicCode("CLS10")).toBe(true);
    expect(isValidAcademicCode("MATH_101")).toBe(true);
    expect(isValidAcademicCode("BAD CODE!")).toBe(false);
    expect(isValidAcademicCode("")).toBe(false);
  });

  it("enforces class-teacher vs subject-teacher assignment invariants", () => {
    expect(
      validateTeacherAssignmentInput({
        academic_session_id: "s1",
        staff_id: "st1",
        section_id: "sec1",
        subject_id: null,
        is_class_teacher: true,
      }),
    ).toBeNull();

    expect(
      validateTeacherAssignmentInput({
        academic_session_id: "s1",
        staff_id: "st1",
        section_id: "sec1",
        subject_id: "sub1",
        is_class_teacher: true,
      }),
    ).toMatch(/must not bind a specific subject/);

    expect(
      validateTeacherAssignmentInput({
        academic_session_id: "s1",
        staff_id: "st1",
        section_id: "sec1",
        subject_id: null,
        is_class_teacher: false,
      }),
    ).toMatch(/Select a subject/);
  });

  it("parses distinct competency descriptor levels", () => {
    expect(parseDescriptorLevels("Emerging, Developing, Proficient, Exemplary")).toEqual({
      ok: true,
      levels: ["Emerging", "Developing", "Proficient", "Exemplary"],
    });
    expect(parseDescriptorLevels("OnlyOne")).toMatchObject({ ok: false });
    expect(parseDescriptorLevels("Low, low")).toMatchObject({ ok: false });
  });

  it("maps mastery percentages to the correct NCF-SE band", () => {
    expect(masteryBandColor(92).label).toBe("Exemplary");
    expect(masteryBandColor(74).label).toBe("Secure");
    expect(masteryBandColor(58).label).toBe("Developing");
    expect(masteryBandColor(32).label).toBe("Needs Support");
  });

  it("builds RFC-4180 escaped CSV exports", () => {
    const csv = buildCsv(
      ["Section", "Subject", "Average"],
      [["Class 10 A", 'Science, "Lab"', 84.5]],
    );
    expect(csv).toBe('Section,Subject,Average\nClass 10 A,"Science, ""Lab""",84.5');
  });
});
