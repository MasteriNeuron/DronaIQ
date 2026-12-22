import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, medicalFor } from "@/lib/modules/medical/http";

// Permission is the broad staff one on purpose: the database function decides, per call, who is a principal, nurse, counsellor, safeguarding officer, teacher or verified guardian.
export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ ctx }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.designations.list(c)); });
export const POST = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.designations.save(c, await readJson(req))); });
