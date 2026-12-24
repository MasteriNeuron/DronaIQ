import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

export const POST = tenantRoute(["transport:manage", "transport:parent_read"], "transport_compliance", async ({ req, ctx }) => {
  const svc = createTransportFleetService(createAdminClient());
  const res = await svc.applyForSeat(ctx, await readJson(req)) as { replayed?: boolean };
  return json(res, res?.replayed ? 200 : 201);
});
