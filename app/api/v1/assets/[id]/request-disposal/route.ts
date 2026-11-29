import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAssetsService } from "@/lib/modules/assets/service";

export const POST = tenantRoute<{ id: string }>("campus_ops:write", "core.campus_ops", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createAssetsService(createAdminClient());
  const updated = await svc.requestDisposal(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(updated);
  
});
