import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createRecruitmentService } from "@/lib/modules/recruitment/service";

export const PATCH = tenantRoute<{ id: string }>("hr:office", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createRecruitmentService(createAdminClient());
  const updated = await svc.updateApplication(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(updated);
  
});
