import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

/**
 * Provider status only. Location data is NOT accepted on this staff API any more: pings arrive exclusively from authenticated
 * vehicle devices at /api/device/transport-gps (signed, vehicle-bound, active-trip checked).
 */
export const GET = tenantRoute("transport:read", "transport_compliance", async () => {
  const svc = createTransportFleetService(createAdminClient());
  return json(svc.getGpsStatus());
});
