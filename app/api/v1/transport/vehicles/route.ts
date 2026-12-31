import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Adds a bus or van to the school's fleet so it can be given to a route. */
export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx, svc }) =>
  json(await svc.transport.createVehicle(ctx, await readJson(req)), 201));
