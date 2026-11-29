import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

const idOf = (id: string) => { if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found"); return id; };

export const GET = tenantRoute<{ id: string }>("staff:read", "core.rbac", async ({ ctx, svc, params }) => {
  const row = await svc.staff.get(ctx.tenantId, idOf(params.id));
  if (!row) throw new ApiError(404, "not_found");
  return json(row);
});

export const PATCH = tenantRoute<{ id: string }>("staff:manage", "core.rbac", async ({ req, ctx, svc, params }) =>
  json(await svc.staff.update({ tenantId: ctx.tenantId, userId: ctx.userId }, idOf(params.id), await readJson(req))));
