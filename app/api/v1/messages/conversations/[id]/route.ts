import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

const idOf = (id: string) => { if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found"); return id; };

export const GET = tenantRoute<{ id: string }>(["messaging:participate", "messaging:moderate"], "core.messaging", async ({ ctx, svc, params }) =>
  json(await svc.messaging.get(ctx, idOf(params.id))));

export const POST = tenantRoute<{ id: string }>("messaging:participate", "core.messaging", async ({ req, ctx, svc, params }) =>
  json(await svc.messaging.post(ctx, idOf(params.id), await readJson(req)), 201));
