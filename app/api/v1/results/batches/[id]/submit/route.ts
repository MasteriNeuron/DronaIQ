import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";

export const POST = tenantRoute<{ id: string }>("results:submit", "core.results", async ({ req, ctx, params }) => {
  let reason: string | undefined;
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const body = (await readJson(req)) as { reason?: unknown } | null;
    if (body && typeof body.reason === "string") reason = body.reason;
  }
  const svc = createResultsService(createAdminClient());
  const batch = await svc.submitForModeration(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    reason,
  );
  return json({ batch });
});
