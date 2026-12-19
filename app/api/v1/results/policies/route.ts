import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createResultsService } from "@/lib/modules/results/service";

export const GET = tenantRoute(
  ["results:configure", "results:process", "results:submit", "results:moderate", "results:approve"],
  "core.results",
  async ({ url, ctx }) => {
    const svc = createResultsService(createAdminClient());
    const policyCode = url.searchParams.get("policy_code") ?? undefined;
    const items = await svc.listPolicies(ctx.tenantId, policyCode);
    return json({ items });
  },
);

export const POST = tenantRoute("results:configure", "core.results", async ({ req, ctx }) => {
  const body = await readJson(req);
  const svc = createResultsService(createAdminClient());
  const policy = await svc.createPolicyVersion(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    body,
  );
  return json({ policy }, 201);
});
