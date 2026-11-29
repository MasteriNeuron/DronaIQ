import type { PromotionPlan } from "./schemas";

export interface PromotionValidation {
  valid: boolean;
  errors: string[];
}

/**
 * Pure domain validation for a promotion plan.
 * Validates:
 * - from_session_id !== to_session_id
 * - No duplicate student_ids
 * - promote/detain decisions have target_class_id + target_section_id
 * - graduate decisions do NOT have targets
 * - No duplicate roll numbers in the same target section
 */
export function validatePromotionPlan(plan: PromotionPlan): PromotionValidation {
  const errors: string[] = [];

  // Same-session rejection
  if (plan.from_session_id === plan.to_session_id) {
    errors.push("Cannot promote into the same academic session (from_session_id === to_session_id)");
  }

  // Duplicate student_ids
  const studentIds = plan.decisions.map((d) => d.student_id);
  const seen = new Set<string>();
  for (const sid of studentIds) {
    if (seen.has(sid)) {
      errors.push(`Duplicate student_id: ${sid}`);
    }
    seen.add(sid);
  }

  // Per-decision validation
  for (const decision of plan.decisions) {
    if (decision.action === "promote" || decision.action === "detain") {
      if (!decision.target_class_id || !decision.target_section_id) {
        errors.push(
          `${decision.action} decision for student ${decision.student_id} requires target_class_id and target_section_id`,
        );
      }
    }
    if (decision.action === "graduate") {
      if (decision.target_class_id || decision.target_section_id) {
        errors.push(
          `graduate decision for student ${decision.student_id} must not include target_class_id or target_section_id`,
        );
      }
    }
  }

  // Duplicate roll numbers in same target section
  const rollBySection = new Map<string, Map<number, string>>();
  for (const decision of plan.decisions) {
    if (decision.target_section_id && decision.new_roll_no != null) {
      let sectionRolls = rollBySection.get(decision.target_section_id);
      if (!sectionRolls) {
        sectionRolls = new Map();
        rollBySection.set(decision.target_section_id, sectionRolls);
      }
      const existingStudent = sectionRolls.get(decision.new_roll_no);
      if (existingStudent) {
        errors.push(
          `Duplicate roll number ${decision.new_roll_no} in target section ${decision.target_section_id}: students ${existingStudent} and ${decision.student_id}`,
        );
      } else {
        sectionRolls.set(decision.new_roll_no, decision.student_id);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
