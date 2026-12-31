import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";

/** The routes screen also needs the fleet's vehicles and its drivers/attendants to fill its pickers; the summary function does not return them. */
export const GET = tenantRoute("transport:read", "transport_compliance", async ({ ctx, svc }) => {
  const db = createAdminClient();
  const [snap, vehicles, staff] = await Promise.all([
    svc.transport.snapshot(ctx),
    db.from("transport_vehicles").select("id, reg_no, route_label").eq("tenant_id", ctx.tenantId).eq("active", true).order("reg_no").limit(500),
    db.from("transport_staff").select("id, role, full_name, vehicle_id").eq("tenant_id", ctx.tenantId).eq("active", true).in("role", ["driver", "attendant"]).order("full_name").limit(500),
  ]);
  return json({ ...snap, vehicles: vehicles.data ?? [], staff: staff.data ?? [] });
});

export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx, svc }) =>
  json(await svc.transport.createRoute(ctx, await readJson(req)), 201));
