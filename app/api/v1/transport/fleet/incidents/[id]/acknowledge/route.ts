import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const POST = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "transport_incident", params.id);
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.acknowledgeIncident(ctx, params.id));
});
