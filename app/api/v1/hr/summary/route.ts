import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const GET = tenantRoute("hr:office", "core.hr", async ({ ctx }) => {
  const svc = createHrService(createAdminClient());
  return json(await svc.getHrSummary(ctx.tenantId));
});
