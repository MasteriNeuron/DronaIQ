import { tenantRoute } from "@/lib/api/v1";
import { json, readJson, ApiError } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

const campusParam = (url: URL) => { const c = url.searchParams.get("campus_id"); if (c && !/^[0-9a-f-]{36}$/.test(c)) throw new ApiError(400, "invalid_request"); return c; };
export const GET = tenantRoute("campus:manage", "core.multicampus", async ({ url, ctx, svc }) => json({ items: await svc.multicampus.scopes(ctx, campusParam(url)) }));
/** campus_id null = the explicit school-wide marker. The database refuses changing your own scope. */
export const PUT = tenantRoute("campus:manage", "core.multicampus", async ({ req, ctx, svc }) => json({ id: await svc.multicampus.setScope(ctx, S.scopeSetSchema.parse(await readJson(req))) }));
export const DELETE = tenantRoute("campus:manage", "core.multicampus", async ({ req, ctx, svc }) => { await svc.multicampus.clearScope(ctx, S.scopeClearSchema.parse(await readJson(req))); return json({ ok: true }); });
