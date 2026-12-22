import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, medicalFor, queryOf } from "@/lib/modules/medical/http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.emergency.list(c, queryOf(req))); });
