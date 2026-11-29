import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("transport:read", "transport_compliance", async ({ ctx, svc }) =>
  json((await svc.transport.snapshot(ctx)).notices));

export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx, svc }) =>
  json(await svc.transport.createNotice(ctx, await readJson(req)), 201));
