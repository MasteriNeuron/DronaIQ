import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, facilitiesFor } from "@/lib/modules/facilities/http";

export const DELETE = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ ctx, params }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.documents.remove(c, params.id)); });
