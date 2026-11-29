import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const PUT = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ req, ctx, params, svc }) =>
  json(await svc.transport.replaceStops(ctx, params.id, await readJson(req))));
