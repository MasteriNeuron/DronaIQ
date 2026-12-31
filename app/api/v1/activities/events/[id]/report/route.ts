import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.eventReport(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
  ));
});
