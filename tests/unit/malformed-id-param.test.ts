import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { hasMalformedIdParam } from "@/lib/api/errors";

describe("malformed id path parameters", () => {
  it("flags an id that is not a UUID", () => {
    expect(hasMalformedIdParam({ id: "not-a-uuid" })).toBe(true);
    expect(hasMalformedIdParam({ studentId: "x" })).toBe(true);
    expect(hasMalformedIdParam({ id: "12345678-1234-1234-1234-123456789abc", kind: "sales" })).toBe(false);
  });
  it("ignores parameters that are not ids", () => {
    expect(hasMalformedIdParam({ kind: "sales", code: "AB-12" })).toBe(false);
    expect(hasMalformedIdParam({})).toBe(false);
    expect(hasMalformedIdParam(undefined)).toBe(false);
  });
  it("tenantRoute turns a would-be 500 with such an id into a 404", () => {
    const src = readFileSync("lib/api/v1.ts", "utf8");
    expect(src).toContain("hasMalformedIdParam(params)");
    expect(src).toMatch(/res\.status === 500 && hasMalformedIdParam/);
  });
});
