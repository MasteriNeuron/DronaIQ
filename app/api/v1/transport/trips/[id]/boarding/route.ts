import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const POST = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ req, ctx, params, svc }) =>
  json(await svc.transport.recordBoarding(ctx, params.id, await readJson(req)), 201));
