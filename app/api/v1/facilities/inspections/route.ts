import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, facilitiesFor, queryOf } from "@/lib/modules/facilities/http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.inspections.list(c, queryOf(req))); });
export const POST = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.inspections.schedule(c, await readJson(req)), 201); });
