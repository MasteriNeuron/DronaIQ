import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("event Mark Completed explains the end-date rule", () => {
  const src = readFileSync("app/admin/(console)/events/manage/EventManageConsole.tsx", "utf8");
  it("is disabled before the end date and says why", () => {
    expect(src).toContain("selected.ends_on > localYmd()");
    expect(src).toContain("only on or after its end date");
  });
});
