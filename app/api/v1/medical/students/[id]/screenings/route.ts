import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, medicalFor } from "@/lib/modules/medical/http";

export const GET = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ ctx, params }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.student.screenings(c, params.id)); });
export const POST = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ req, ctx, params }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.student.saveScreening(c, params.id, await readJson(req)), 201); });
