import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// public.academic_sessions has `is_active`, not `is_current`. Asking for a missing column made the whole
// query fail quietly, which left the Session dropdown empty.
const FILES = [
  "attendance", "fees", "timetable", "exams", "results", "hr", "admissions",
].map((m) => `app/admin/(console)/${m}/_lib/directory.ts`);

describe("session lists read the real column", () => {
  for (const f of FILES) {
    it(`${f} selects is_active`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/select\("id, name, is_current"\)/);
      expect(src).not.toMatch(/order\("is_current"/);
      expect(src).toMatch(/is_active/);
    });
  }
  it("student cards look up the active session by is_active", () => {
    expect(readFileSync("lib/modules/credentials/cards.ts", "utf8")).not.toMatch(/eq\("is_current"/);
  });
});
