import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  const service = createActivitiesService(createAdminClient());
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  return json(await service.runReminders({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, body));
});
