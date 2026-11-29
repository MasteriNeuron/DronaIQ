import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createRecruitmentService } from "@/lib/modules/recruitment/service";

export const POST = tenantRoute<{ id: string }>("hr:approve", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  const svc = createRecruitmentService(createAdminClient());
  const updated = await svc.approveOffer(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    body,
    extractAndHashClientIp(req),
  );
  return json(updated);
  
});
