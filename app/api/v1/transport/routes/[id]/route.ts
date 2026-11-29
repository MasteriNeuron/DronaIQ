import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const PATCH = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ req, ctx, params, svc }) =>
  json(await svc.transport.updateRoute(ctx, params.id, await readJson(req))));
