/** Builds a paper blueprint in the shape the database validates: uppercase section code, slots with count and marks, and totals that add up. */
export const OBJECTIVE_TYPES = ["mcq", "msq", "true_false"] as const;

export type BlueprintInput = {
  questionType: string;
  count: number;
  marksEach: number;
  durationMinutes: number;
};

export type BlueprintResult = { ok: true; config: Record<string, unknown>; totalMarks: number } | { ok: false; error: string };

export function buildBlueprintConfig(input: BlueprintInput): BlueprintResult {
  const { questionType, count, marksEach, durationMinutes } = input;
  if (!Number.isInteger(count) || count < 1 || count > 100) return { ok: false, error: "Number of questions must be a whole number from 1 to 100." };
  if (!Number.isFinite(marksEach) || marksEach <= 0 || marksEach > 100) return { ok: false, error: "Marks for each question must be more than 0 and at most 100." };
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 480) return { ok: false, error: "Duration must be a whole number of minutes from 1 to 480." };
  if ((OBJECTIVE_TYPES as readonly string[]).includes(questionType) && marksEach > 5) {
    return { ok: false, error: "A multiple-choice or true/false question can be worth at most 5 marks." };
  }
  const sectionMarks = Math.round(count * marksEach * 100) / 100;
  if (sectionMarks > 1000) return { ok: false, error: "The paper total cannot be more than 1000 marks." };
  return {
    ok: true,
    totalMarks: sectionMarks,
    config: {
      total_marks: sectionMarks,
      duration_minutes: durationMinutes,
      sections: [
        {
          code: "A",
          title: "Section A",
          marks: sectionMarks,
          slots: [{ question_type: questionType, count, marks_each: marksEach }],
        },
      ],
    },
  };
}
