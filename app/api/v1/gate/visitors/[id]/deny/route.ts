import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createGateService } from "@/lib/modules/gate/service";

export const POST = tenantRoute<{ id: string }>("campus_ops:read", "core.campus_ops", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createGateService(createAdminClient());
  const updated = await svc.denyVisitor(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    await readJson(req),
  );
  return json(updated);
  
});
