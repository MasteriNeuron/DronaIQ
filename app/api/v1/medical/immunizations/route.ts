import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, medicalFor, queryOf } from "@/lib/modules/medical/http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.immunizations.list(c, queryOf(req))); });
export const POST = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.immunizations.save(c, await readJson(req))); });
