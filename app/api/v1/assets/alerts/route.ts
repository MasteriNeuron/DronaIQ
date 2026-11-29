import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createAssetsService } from "@/lib/modules/assets/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const daysParam = Number(url.searchParams.get("window_days") ?? "30");
  const windowDays = Number.isFinite(daysParam) && daysParam > 0 ? Math.floor(daysParam) : 30;
  const svc = createAssetsService(createAdminClient());
  return json(await svc.getAlerts(ctx.tenantId, windowDays));
  
});
