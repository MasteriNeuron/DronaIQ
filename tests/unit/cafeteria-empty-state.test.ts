import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("cafeteria dashboard with no facility set up", () => {
  it("lists facilities first and skips the dashboard call when there are none (no 404 banner)", () => {
    const s = readFileSync("app/admin/(console)/cafeteria/CafeteriaDashboardConsole.tsx", "utf8");
    const list = s.indexOf("cafeteriaApi.listFacilities()");
    const guard = s.indexOf("facList.length === 0");
    const dash = s.indexOf("cafeteriaApi.getDashboard(");
    expect(list).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(list);
    expect(dash).toBeGreaterThan(guard);
    expect(s).not.toMatch(/Promise\.all\(\[\s*cafeteriaApi\.listFacilities/);
  });
});
