import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

export const GET = tenantRoute("transport:read", "transport_compliance", async ({ ctx }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json({ items: await svc.listZones(ctx.tenantId) });
});

export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.createZone(ctx, await readJson(req)), 201);
});
