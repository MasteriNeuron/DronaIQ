import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";

export const POST = tenantRoute<{ id: string }>("results:approve", "core.results", async ({ ctx, params }) => {
  const svc = createResultsService(createAdminClient());
  const policy = await svc.approvePolicyVersion(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
  );
  return json({ policy });
});
