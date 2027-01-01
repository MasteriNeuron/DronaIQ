import { describe, expect, it } from "vitest";
import { buildQuestionAnswer } from "../../app/admin/(console)/exams/_lib/answer";

describe("exam question answers match the database shape", () => {
  it("single and multiple choice use keys", () => {
    expect(buildQuestionAnswer("mcq", "B", "")).toEqual({ ok: true, answer: { keys: ["B"] } });
    expect(buildQuestionAnswer("msq", "C", "")).toEqual({ ok: true, answer: { keys: ["C"] } });
  });
  it("true/false, numerical, short and long answers", () => {
    expect(buildQuestionAnswer("true_false", "A", "")).toEqual({ ok: true, answer: { value: true } });
    expect(buildQuestionAnswer("true_false", "B", "")).toEqual({ ok: true, answer: { value: false } });
    expect(buildQuestionAnswer("numerical", "A", " 56 ")).toEqual({ ok: true, answer: { value: 56 } });
    expect(buildQuestionAnswer("short_answer", "A", "Delhi | New Delhi")).toEqual({ ok: true, answer: { accepted: ["Delhi", "New Delhi"] } });
    expect(buildQuestionAnswer("long_answer", "A", "Photosynthesis is...")).toEqual({ ok: true, answer: { model_answer: "Photosynthesis is..." } });
  });
  it("missing or wrong answers give a sentence, not a made-up answer", () => {
    for (const [t, v] of [["numerical", ""], ["numerical", "abc"], ["short_answer", " | "], ["long_answer", ""]] as const) {
      const r = buildQuestionAnswer(t, "A", v);
      expect(r.ok).toBe(false);
    }
  });
});
