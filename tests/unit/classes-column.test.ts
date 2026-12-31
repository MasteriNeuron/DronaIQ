import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// public.classes has `sort_order`, not `display_order`. Asking for a missing column makes the whole
// query fail quietly, which left every class dropdown empty in these consoles.
const FILES = ["attendance", "fees", "timetable", "exams", "results"].map(
  (m) => `app/admin/(console)/${m}/_lib/directory.ts`,
);

describe("class lists read the real column", () => {
  for (const f of FILES) {
    it(`${f} orders classes by sort_order`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/display_order/);
      expect(src).toMatch(/sort_order/);
    });
  }
});
