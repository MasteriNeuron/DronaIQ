import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const POST = tenantRoute<{ id: string }>("results:approve", "core.results", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "result_moderation", params.id);
  const body = await readJson(req);
  const svc = createResultsService(createAdminClient());
  const proposal = await svc.decideModeration(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    body,
  );
  return json({ proposal });
});
