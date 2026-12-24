import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

export const POST = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ req, ctx, params }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.resolveIncident(ctx, params.id, await readJson(req)));
});
