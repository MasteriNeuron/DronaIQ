import { z } from "zod";

export const promotionDecisionSchema = z
  .object({
    student_id: z.string().uuid(),
    action: z.enum(["promote", "detain", "graduate"]),
    target_class_id: z.string().uuid().optional(),
    target_section_id: z.string().uuid().optional(),
    new_roll_no: z.number().int().min(1).optional(),
  })
  .refine(
    (v) => {
      if (v.action === "promote" || v.action === "detain") {
        return !!v.target_class_id && !!v.target_section_id;
      }
      return true;
    },
    {
      message: "promote and detain decisions require target_class_id and target_section_id",
      path: ["target_class_id"],
    },
  )
  .refine(
    (v) => {
      if (v.action === "graduate") {
        return !v.target_class_id && !v.target_section_id;
      }
      return true;
    },
    {
      message: "graduate decisions must not include target_class_id or target_section_id",
      path: ["target_class_id"],
    },
  );

export type PromotionDecision = z.infer<typeof promotionDecisionSchema>;

export const promotionPlanSchema = z.object({
  from_session_id: z.string().uuid(),
  to_session_id: z.string().uuid(),
  from_section_id: z.string().uuid(),
  decisions: z.array(promotionDecisionSchema).min(1).max(500),
});

export type PromotionPlan = z.infer<typeof promotionPlanSchema>;
