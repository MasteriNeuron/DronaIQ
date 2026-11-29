import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createGateService } from "@/lib/modules/gate/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const maxHoursParam = Number(url.searchParams.get("max_hours") ?? "4");
  const maxHours = Number.isFinite(maxHoursParam) && maxHoursParam > 0 ? maxHoursParam : 4;
  const svc = createGateService(createAdminClient());
  const result = await svc.listActiveVisitors(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    maxHours,
  );
  return json(result);
  
});
