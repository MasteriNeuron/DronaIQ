import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createGateService } from "@/lib/modules/gate/service";

export const POST = tenantRoute<{ id: string }>("campus_ops:gate", "core.campus_ops", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createGateService(createAdminClient());
  const updated = await svc.checkoutVisitor(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    extractAndHashClientIp(req),
  );
  return json(updated);
  
});
