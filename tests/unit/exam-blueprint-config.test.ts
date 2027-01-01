import { describe, expect, it } from "vitest";
import { buildBlueprintConfig } from "../../app/admin/(console)/exams/_lib/blueprint";

describe("exam blueprint config matches the database rules", () => {
  it("builds one uppercase section whose marks add up", () => {
    const r = buildBlueprintConfig({ questionType: "mcq", count: 10, marksEach: 1, durationMinutes: 60 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cfg = r.config as { total_marks: number; duration_minutes: number; sections: { code: string; marks: number; slots: { question_type: string; count: number; marks_each: number }[] }[] };
    expect(cfg.total_marks).toBe(10);
    expect(cfg.duration_minutes).toBe(60);
    expect(cfg.sections[0]!.code).toMatch(/^[A-Z][A-Z0-9]{0,5}$/);
    expect(cfg.sections[0]!.marks).toBe(cfg.total_marks);
    expect(cfg.sections[0]!.slots[0]).toEqual({ question_type: "mcq", count: 10, marks_each: 1 });
  });
  it("handles half marks without float drift", () => {
    const r = buildBlueprintConfig({ questionType: "short_answer", count: 3, marksEach: 2.5, durationMinutes: 30 });
    expect(r.ok && r.totalMarks).toBe(7.5);
  });
  it("rejects values the database would reject, with a sentence", () => {
    const bad = [
      { questionType: "mcq", count: 0, marksEach: 1, durationMinutes: 60 },
      { questionType: "mcq", count: 2.5, marksEach: 1, durationMinutes: 60 },
      { questionType: "mcq", count: 5, marksEach: 0, durationMinutes: 60 },
      { questionType: "mcq", count: 5, marksEach: 6, durationMinutes: 60 },
      { questionType: "long_answer", count: 5, marksEach: 5, durationMinutes: 0 },
      { questionType: "long_answer", count: 100, marksEach: 50, durationMinutes: 60 },
    ];
    for (const b of bad) {
      const r = buildBlueprintConfig(b);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(10);
    }
  });
});
