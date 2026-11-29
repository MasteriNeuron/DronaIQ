import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { pickFilters, idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Staff see the full explainable view; a parent or student only sees what a teacher has published, in soft wording. */
export const GET = tenantRoute<{ id: string }>(["academic_intel:read", "academic_intel:read_own_children", "academic_intel:read_self"], "core.academic_intelligence", async ({ url, ctx, svc, params }) =>
  json(await svc.academic.studentCompetencies(ctx, idOr404(params.id), pickFilters(url, ["academic_session_id"]).academic_session_id)));
