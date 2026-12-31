import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RECORD_SOURCES } from "@/components/admin/RecordSelect";

describe("RecordSelect", () => {
  it("every source points at an existing list route", () => {
    for (const [kind, s] of Object.entries(RECORD_SOURCES)) {
      const route = `app${s.url}/route.ts`;
      expect(() => readFileSync(route, "utf8"), kind).not.toThrow();
    }
  });
  it("reads a row as a name, with its code when there is one", () => {
    expect(RECORD_SOURCES.vendor.label({ name: "Hazratganj Stationers", vendor_code: "NPA-V001" })).toBe("Hazratganj Stationers (NPA-V001)");
    expect(RECORD_SOURCES.hostel.label({ name: "Boys Hostel" })).toBe("Boys Hostel");
  });
  it("sends no limit to routes that reject it", () => {
    expect(RECORD_SOURCES.hostel.query).toBe("");
    expect(RECORD_SOURCES.vendor.query).toBe("");
  });
});
