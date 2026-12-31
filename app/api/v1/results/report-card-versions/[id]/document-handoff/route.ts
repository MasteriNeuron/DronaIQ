import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const POST = tenantRoute<{ id: string }>("results:publish", "core.results", async ({ ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "report_card_version", params.id);
  const svc = createResultsService(createAdminClient());
  const handoff = await svc.requestDocumentHandoff(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
  );
  return json({ handoff }, 501);
});
