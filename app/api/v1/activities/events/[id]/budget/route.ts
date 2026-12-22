import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.getBudget({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id));
});

export const POST = tenantRoute<{ id: string }>("campus_life:record", "core.campus_life", async ({ req, ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.saveBudgetLine({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req)), 201);
});

/** submit, approve or reject the budget. Approval is for principals and is refused for whoever submitted it. */
export const PUT = tenantRoute<{ id: string }>("campus_life:record", "core.campus_life", async ({ req, ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.decideBudget({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req)));
});
