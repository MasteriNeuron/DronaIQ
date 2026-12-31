import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Routes screen reads snapshot.staff / snapshot.vehicles. The summary function only returns routes, trips,
// notices, students and assignments, so the page crashed ("Cannot read properties of undefined (reading 'filter')").
describe("transport routes snapshot", () => {
  it("the API adds the active vehicles and drivers/attendants for the school", () => {
    const src = readFileSync("app/api/v1/transport/routes/route.ts", "utf8");
    expect(src).toMatch(/from\("transport_vehicles"\)[\s\S]*eq\("tenant_id", ctx\.tenantId\)/);
    expect(src).toMatch(/from\("transport_staff"\)[\s\S]*eq\("tenant_id", ctx\.tenantId\)/);
    expect(src).toMatch(/vehicles: vehicles\.data \?\? \[\], staff: staff\.data \?\? \[\]/);
  });
  it("the page tolerates a snapshot with no staff list", () => {
    const src = readFileSync("app/admin/(console)/transport/routes/RoutesConsole.tsx", "utf8");
    expect(src).not.toMatch(/snapshot\.staff\.filter/);
  });
});
