import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { pickFilters, idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Educator-only. No parent or student permission reaches this route. */
export const GET = tenantRoute<{ id: string }>("academic_intel:read", "core.academic_intelligence", async ({ url, ctx, svc, params }) =>
  json(await svc.academic.classGaps(ctx, idOr404(params.id), pickFilters(url, ["academic_session_id"]).academic_session_id)));
