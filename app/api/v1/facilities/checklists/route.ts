import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, facilitiesFor } from "@/lib/modules/facilities/http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ ctx }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.checklists.list(c)); });
export const POST = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.checklists.save(c, await readJson(req)), 201); });
