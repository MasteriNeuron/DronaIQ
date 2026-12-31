import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("campus list for pickers", () => {
  const route = readFileSync("app/api/v1/campuses/route.ts", "utf8");
  it("is open to any staff role through the door permissions, not campus:read", () => {
    expect(route).toMatch(/"notifications:read", "portal:read"/);
    expect(route).not.toMatch(/campus:read|campus:manage/);
  });
  it("returns only what a picker needs", () => {
    expect(route).not.toMatch(/student_capacity|city|opened_on/);
  });
  it("CampusSelect reads this route", () => {
    expect(readFileSync("components/admin/CampusSelect.tsx", "utf8")).toContain('"/api/v1/campuses"');
  });
});
