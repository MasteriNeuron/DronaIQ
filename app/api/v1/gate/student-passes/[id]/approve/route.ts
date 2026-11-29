import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createGateService } from "@/lib/modules/gate/service";

export const POST = tenantRoute<{ id: string }>("campus_ops:gate", "core.campus_ops", async ({ req, ctx, params }) => {
  const { id } = params;
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  const svc = createGateService(createAdminClient());
  const updated = await svc.approveStudentPass(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    body,
    extractAndHashClientIp(req),
  );
  return json(updated);
  
});
