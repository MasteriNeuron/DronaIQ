import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const POST = tenantRoute<{ id: string }>("academics:manage", "core.academics", async ({ req, ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  return json(await svc.staff.assign({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, await readJson(req)), 201);
});
