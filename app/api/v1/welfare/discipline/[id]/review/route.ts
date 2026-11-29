import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createWelfareService } from "@/lib/modules/welfare/service";

export const POST = tenantRoute<{ id: string }>("campus_life:approve", "core.campus_life", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createWelfareService(createAdminClient());
  return json(
    await svc.reviewDisciplineRecord(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      await readJson(req),
      extractAndHashClientIp(req),
    ),
  );
  
});
