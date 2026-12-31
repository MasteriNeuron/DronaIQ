import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, medicalFor } from "@/lib/modules/medical/http";

export const POST = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => { const svc = medicalFor(); const c = ctxOf(ctx); return json(await svc.inventory.saveSupply(c, await readJson(req))); });
