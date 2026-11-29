import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, pageFrom, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const GET = tenantRoute("biometric:manage", "core.attendance", async ({ url, ctx, svc }) => {
  const t = url.searchParams.get("entity_type");
  return json(await svc.attendance.mapList(ctx.tenantId, t === "student" || t === "staff" ? t : undefined, pageFrom(url)));
});

export const POST = tenantRoute("biometric:manage", "core.attendance", async ({ req, ctx, svc }) =>
  json(await svc.attendance.mapUpsert(ctx, await readJson(req)), 201));

/** DELETE /api/v1/biometric/mappings?id=<mapping id> */
export const DELETE = tenantRoute("biometric:manage", "core.attendance", async ({ url, ctx, svc }) => {
  const id = url.searchParams.get("id") ?? "";
  if (!uuid.safeParse(id).success) throw new ApiError(400, "invalid_request", "id is required");
  await svc.attendance.mapDelete(ctx, id);
  return json({ ok: true });
});
