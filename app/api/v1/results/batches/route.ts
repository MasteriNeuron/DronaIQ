import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";

export const GET = tenantRoute(
  ["results:process", "results:submit", "results:moderate", "results:approve", "results:publish"],
  "core.results",
  async ({ url, ctx }) => {
    const svc = createResultsService(createAdminClient());
    const items = await svc.listBatches(ctx.tenantId, {
      exam_term_id: url.searchParams.get("exam_term_id") ?? undefined,
      section_id: url.searchParams.get("section_id") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });
    return json({ items });
  },
);

export const POST = tenantRoute("results:process", "core.results", async ({ req, ctx }) => {
  const body = await readJson(req);
  const svc = createResultsService(createAdminClient());
  const result = await svc.createBatch(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    body,
  );
  return json(result, result.replayed ? 200 : 201);
});
