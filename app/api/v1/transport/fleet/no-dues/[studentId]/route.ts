import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const GET = tenantRoute<{ studentId: string }>(["transport:parent_read", "transport:read"], "transport_compliance", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "student", params.studentId);
  const sessionId = new URL(req.url).searchParams.get("academic_session_id") ?? undefined;
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.checkNoDues(ctx, params.studentId, sessionId));
});
