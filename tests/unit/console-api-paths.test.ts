import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("finance console API paths", () => {
  it("revenue analytics client points at an existing route", () => {
    const api = readFileSync("app/admin/(console)/finance/_lib/api.ts", "utf8");
    expect(api).toContain('"/api/v1/finance/revenue/analytics"');
    expect(api).not.toMatch(/"\/api\/v1\/finance\/revenue"/);
    expect(existsSync("app/api/v1/finance/revenue/analytics/route.ts")).toBe(true);
  });
});
