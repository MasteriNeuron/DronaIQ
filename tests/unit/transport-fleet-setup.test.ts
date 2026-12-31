import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("transport can be set up from scratch", () => {
  const sql = read("supabase/migrations/20261231000530_transport_vehicle_and_staff_create.sql");
  it("the database can add a vehicle and a driver or attendant, for the principal and admin staff only", () => {
    expect(sql).toMatch(/function public\.transport_vehicle_create/);
    expect(sql).toMatch(/function public\.transport_staff_create/);
    expect(sql.match(/'super_admin', 'principal', 'admin_staff'/g)?.length).toBe(2);
    expect(sql).toMatch(/grant execute on function public\.transport_vehicle_create[^;]*service_role/);
    expect(sql).toMatch(/grant execute on function public\.transport_staff_create[^;]*service_role/);
  });
  it("the API routes need the manage permission", () => {
    for (const f of ["app/api/v1/transport/vehicles/route.ts", "app/api/v1/transport/staff/route.ts"]) {
      expect(read(f)).toContain('"transport:manage"');
    }
  });
  it("the routes screen has forms for both", () => {
    const ui = read("components/transport-ui/TransportOperationsClient.tsx");
    expect(ui).toContain("/api/v1/transport/vehicles");
    expect(ui).toContain("/api/v1/transport/staff");
    expect(ui).toContain("Add vehicle, driver or attendant");
  });
  it("the vehicle number is checked the same way the table checks it", () => {
    expect(read("lib/modules/transport-operations/service.ts")).toContain("A-Z0-9]{6,12}");
    expect(read("supabase/migrations/20261128000018_phase5_campus_bridges.sql")).toContain("^[A-Z0-9]{6,12}$");
  });
});
