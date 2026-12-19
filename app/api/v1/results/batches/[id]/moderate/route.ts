import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";

export const POST = tenantRoute<{ id: string }>("results:moderate", "core.results", async ({ req, ctx, params }) => {
  const body = await readJson(req);
  const svc = createResultsService(createAdminClient());
  const proposal = await svc.proposeModeration(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    body,
  );
  return json({ proposal }, 201);
});
