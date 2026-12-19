import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute("hr:approve", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const res = await svc.encashLeave(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(res);
});
