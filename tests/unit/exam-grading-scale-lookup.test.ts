import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The term -> grading scale link is a composite (tenant_id, grading_scale_id) key. An embedded select by the single
// column name ("grading_scales:grading_scale_id(*)") cannot be resolved and made marks entry, report cards and
// analytics fail with a 500 for every term. The scale must be read in its own query.
describe("exams service grading scale lookup", () => {
  const src = readFileSync("lib/modules/exams/service.ts", "utf8");
  it("never embeds the grading scale in the term select", () => {
    expect(src).not.toMatch(/grading_scales:grading_scale_id/);
  });
  it("loads the scale through loadTermWithScale", () => {
    expect(src).toMatch(/async function loadTermWithScale/);
    expect((src.match(/loadTermWithScale\(/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
