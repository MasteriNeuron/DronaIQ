import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, facilitiesFor } from "@/lib/modules/facilities/http";

export const GET = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ ctx, params }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.locations.get(c, params.id)); });
export const PATCH = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ req, ctx, params }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.locations.update(c, params.id, await readJson(req))); });
