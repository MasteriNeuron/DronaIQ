import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

/** Issue (first time) or rotate a vehicle's GPS device credential. The token is shown once and never stored. */
export const POST = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ ctx, params }) => {
  const svc = createTransportFleetService(createAdminClient());
  const res = await svc.issueGpsCredential(ctx, params.id);
  return json(res, 201);
});

/** Disable the device and invalidate every issued token for this vehicle. */
export const DELETE = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ ctx, params }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.disableGpsCredential(ctx, params.id));
});
