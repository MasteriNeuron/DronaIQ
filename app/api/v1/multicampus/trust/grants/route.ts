import { tenantRoute } from "@/lib/api/v1";
import { json, readJson, ApiError } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

/** The school authorises one trust member to read its summary figures, until a date. Nothing is visible to the trust without this. */
export const POST = tenantRoute("campus:approve", "core.multicampus", async ({ req, ctx, svc }) => json({ id: await svc.multicampus.grant(ctx, S.grantSchema.parse(await readJson(req))) }, 201));
export const DELETE = tenantRoute("campus:approve", "core.multicampus", async ({ url, ctx, svc }) => {
  const id = url.searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(400, "invalid_request");
  await svc.multicampus.revokeGrant(ctx, id);
  return json({ ok: true });
});
