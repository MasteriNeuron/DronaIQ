/** Builds the answer in the shape the database checks for each question type. Returns an error sentence when the answer is missing or wrong. */
export type QuestionAnswer = { ok: true; answer: Record<string, unknown> } | { ok: false; error: string };

export function buildQuestionAnswer(type: string, correctKey: string, answerText: string): QuestionAnswer {
  const text = answerText.trim();
  switch (type) {
    case "mcq":
    case "msq":
      return { ok: true, answer: { keys: [correctKey] } };
    case "true_false":
      return { ok: true, answer: { value: correctKey === "A" } };
    case "numerical": {
      const n = Number(text);
      if (text === "" || !Number.isFinite(n)) return { ok: false, error: "Enter the correct answer as a number." };
      return { ok: true, answer: { value: n } };
    }
    case "short_answer": {
      // Several accepted answers can be separated with "|".
      const accepted = text.split("|").map((x) => x.trim()).filter(Boolean);
      if (accepted.length === 0) return { ok: false, error: "Enter the accepted answer (use | between several accepted answers)." };
      return { ok: true, answer: { accepted } };
    }
    case "long_answer":
      if (!text) return { ok: false, error: "Enter a model answer for the marker." };
      return { ok: true, answer: { model_answer: text } };
    default:
      return { ok: false, error: "This question type is not supported here." };
  }
}
