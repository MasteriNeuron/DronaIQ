import { tenantRoute } from "@/lib/api/v1";
import { json, readJson, ApiError } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

export const GET = tenantRoute("campus:request", "core.multicampus", async ({ url, ctx, svc }) => {
  const status = url.searchParams.get("status");
  if (status && !["pending", "applied", "rejected", "cancelled"].includes(status)) throw new ApiError(400, "invalid_request");
  return json({ items: await svc.multicampus.requests(ctx, status) });
});
export const POST = tenantRoute("campus:request", "core.multicampus", async ({ req, ctx, svc }) => json({ id: await svc.multicampus.request(ctx, S.requestSchema.parse(await readJson(req))) }, 201));
