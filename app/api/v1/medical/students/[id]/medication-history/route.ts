import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, medicalFor, queryOf } from "@/lib/modules/medical/http";

export const GET = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ req, ctx, params }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.student.medicationHistory(c, params.id, queryOf(req))); });
