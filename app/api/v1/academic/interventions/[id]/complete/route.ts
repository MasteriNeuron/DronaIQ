import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

export const POST = tenantRoute<{ id: string }>("academic_intel:interventions_manage", "core.academic_intelligence", async ({ req, ctx, svc, params }) =>
  json(await svc.academic.interventions.complete(ctx, idOr404(params.id), await readJson(req).catch(() => ({})))));
