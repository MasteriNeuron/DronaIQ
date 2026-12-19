import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

export const GET = tenantRoute("transport:read", "transport_compliance", async () => {
  const svc = createTransportFleetService(createAdminClient());
  return json(svc.getGpsStatus());
});

export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.ingestGpsPing(ctx, await readJson(req)), 201);
});
