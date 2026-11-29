import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Where an AI provider's draft lands. Drafts never change marks. */
export const POST = tenantRoute<{ id: string }>("academic_intel:evidence_write", "core.academic_intelligence", async ({ req, ctx, svc, params }) =>
  json(await svc.academic.grading.attachSuggestions(ctx, idOr404(params.id), await readJson(req))));
