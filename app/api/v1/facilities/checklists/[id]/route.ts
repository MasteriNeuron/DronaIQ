import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, facilitiesFor } from "@/lib/modules/facilities/http";

export const PATCH = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ req, ctx, params }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.checklists.save(c, await readJson(req), params.id)); });
