import { describe, expect, it } from "vitest";
import { validatePromotionPlan } from "@/lib/modules/promotion/engine";
import type { PromotionPlan } from "@/lib/modules/promotion/schemas";

describe("promotion engine", () => {
  const basePlan: PromotionPlan = {
    from_session_id: "sess-2025-26",
    to_session_id: "sess-2026-27",
    from_section_id: "sec-10a",
    decisions: [
      {
        student_id: "student-1",
        action: "promote",
        target_class_id: "class-11",
        target_section_id: "sec-11a",
        new_roll_no: 1,
      },
    ],
  };

  // -------------------------------------------------------------------------
  // Same-session rejection
  // -------------------------------------------------------------------------
  it("rejects promotion into the same session", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      to_session_id: basePlan.from_session_id, // same session
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("same academic session"))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Duplicate student rejection
  // -------------------------------------------------------------------------
  it("rejects duplicate student_ids in decisions", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-1", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a", new_roll_no: 1 },
        { student_id: "student-1", action: "detain", target_class_id: "class-10", target_section_id: "sec-10a", new_roll_no: 2 },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate student_id"))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // promote without target fails
  // -------------------------------------------------------------------------
  it("rejects promote decision without target_class_id/target_section_id", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-1", action: "promote" },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("requires target_class_id"))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // detain without target fails
  // -------------------------------------------------------------------------
  it("rejects detain decision without target_class_id/target_section_id", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-2", action: "detain" },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("requires target_class_id"))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // graduate with target fails
  // -------------------------------------------------------------------------
  it("rejects graduate decision that includes target_class_id/target_section_id", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-3", action: "graduate", target_class_id: "class-11", target_section_id: "sec-11a" },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("must not include target_class_id"))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Duplicate roll numbers in target section
  // -------------------------------------------------------------------------
  it("rejects duplicate roll numbers in the same target section", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-1", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a", new_roll_no: 5 },
        { student_id: "student-2", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a", new_roll_no: 5 },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate roll number"))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Valid plans
  // -------------------------------------------------------------------------
  it("accepts a valid plan with promote, detain, and graduate decisions", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-1", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a", new_roll_no: 1 },
        { student_id: "student-2", action: "detain", target_class_id: "class-10", target_section_id: "sec-10b", new_roll_no: 1 },
        { student_id: "student-3", action: "graduate" },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("allows same roll number in DIFFERENT target sections", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-1", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a", new_roll_no: 1 },
        { student_id: "student-2", action: "promote", target_class_id: "class-11", target_section_id: "sec-11b", new_roll_no: 1 },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(true);
  });

  it("allows decisions without roll numbers (no duplicate roll check needed)", () => {
    const plan: PromotionPlan = {
      ...basePlan,
      decisions: [
        { student_id: "student-1", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a" },
        { student_id: "student-2", action: "promote", target_class_id: "class-11", target_section_id: "sec-11a" },
      ],
    };
    const result = validatePromotionPlan(plan);
    expect(result.valid).toBe(true);
  });
});
