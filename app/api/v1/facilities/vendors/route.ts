import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, facilitiesFor } from "@/lib/modules/facilities/http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ ctx }) => { const svc = facilitiesFor(); const c = ctxOf(ctx); return json(await svc.vendors.list(c)); });
