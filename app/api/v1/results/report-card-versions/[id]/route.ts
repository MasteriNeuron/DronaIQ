import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";

export const GET = tenantRoute<{ id: string }>("report_cards:read", "core.results", async ({ ctx, params }) => {
  const svc = createResultsService(createAdminClient());
  const report_card = await svc.getReportCardVersion(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
  );
  return json({ report_card });
});
