import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { batchTransitionSchema } from "@/lib/modules/results/schemas";
import { createResultsService } from "@/lib/modules/results/service";

export const POST = tenantRoute<{ id: string }>("results:submit", "core.results", async ({ req, ctx, params }) => {
  let reason: string | undefined;
  let expectedOptimisticVersion: number | undefined;
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const parsed = batchTransitionSchema.parse(await readJson(req));
    reason = parsed.reason;
    expectedOptimisticVersion = parsed.expected_optimistic_version;
  }
  const svc = createResultsService(createAdminClient());
  const batch = await svc.submitForModeration(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    reason,
    expectedOptimisticVersion,
  );
  return json({ batch });
});
