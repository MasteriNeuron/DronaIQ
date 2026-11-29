import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Human in the loop: only the assigned teacher can turn a draft into a decision. */
export const POST = tenantRoute<{ id: string }>("academic_intel:grading_approve", "core.academic_intelligence", async ({ req, ctx, svc, params }) =>
  json(await svc.academic.grading.approve(ctx, idOr404(params.id), await readJson(req))));
