import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute("hr:office", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const event = await svc.recordEmploymentEvent(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(event, 201);
});
