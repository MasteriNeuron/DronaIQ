import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";

export const PATCH = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ req, ctx, params, svc }) => {
  const body = await readJson(req);
  if (!body || typeof body !== "object" || Array.isArray(body) || !("action" in body)) {
    throw new ApiError(400, "invalid_request");
  }
  const value = body as Record<string, unknown>;
  if (value.action === "progress") return json(await svc.transport.progressTrip(ctx, params.id, value));
  if (value.action === "complete") return json(await svc.transport.completeTrip(ctx, params.id));
  throw new ApiError(400, "invalid_action");
});
