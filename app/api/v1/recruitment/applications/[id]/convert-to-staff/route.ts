import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createRecruitmentService } from "@/lib/modules/recruitment/service";

export const POST = tenantRoute<{ id: string }>("hr:office", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  const svc = createRecruitmentService(createAdminClient());
  return json(
    await svc.convertToStaff(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      body,
    ),
    201,
  );
  
});
