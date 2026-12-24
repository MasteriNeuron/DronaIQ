import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = tenantRoute<{ id: string }>("campus_life:approve", "core.campus_life", async ({ req, ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.decideEvent(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    await readJson(req),
  ));
});
