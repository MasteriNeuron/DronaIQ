import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

export const GET = tenantRoute("transport:read", "transport_compliance", async ({ ctx }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.getFleetAnalytics(ctx.tenantId));
});
