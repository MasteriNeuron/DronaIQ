import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute("campus_life:manage", "core.campus_life", async ({ url, ctx }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.analytics(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    {
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
    },
  ));
});
