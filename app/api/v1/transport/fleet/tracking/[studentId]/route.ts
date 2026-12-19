import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

export const GET = tenantRoute<{ studentId: string }>(["transport:parent_read", "transport:read"], "transport_compliance", async ({ ctx, params }) => {
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.getParentChildTracking(ctx, params.studentId));
});
