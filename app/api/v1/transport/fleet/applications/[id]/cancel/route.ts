import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const POST = tenantRoute<{ id: string }>(["transport:manage", "transport:parent_read"], "transport_compliance", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "transport_application", params.id);
  const svc = createTransportFleetService(createAdminClient());
  return json(await svc.cancelApplication(ctx, params.id, await readJson(req).catch(() => ({}))));
});
