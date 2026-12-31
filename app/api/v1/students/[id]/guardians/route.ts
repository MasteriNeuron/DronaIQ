import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

/** Links an existing guardian (e.g. a sibling's parent) without creating a duplicate guardian row. */
export const POST = tenantRoute<{ id: string }>("sis:write", "core.sis", async ({ req, ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  if (!(await svc.sis.studentInScope(ctx.tenantId, ctx.userId, params.id))) throw new ApiError(404, "not_found");
  return json(await svc.sis.linkGuardian({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, await readJson(req)), 201);
});
