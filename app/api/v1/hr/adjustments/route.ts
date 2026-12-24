import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute("payroll:manage", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const adj = await svc.createAdjustment(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(adj, 201);
});
