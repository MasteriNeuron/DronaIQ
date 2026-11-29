import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createActivitiesService(createAdminClient());
  return json(
    await svc.getLeaderboard(
      ctx.tenantId,
      url.searchParams.get("academic_session_id") ?? undefined,
    ),
  );
  
});
