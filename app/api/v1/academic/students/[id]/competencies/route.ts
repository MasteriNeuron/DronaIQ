import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { pickFilters, idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Staff see the full explainable view; a parent or student only sees what a teacher has published, in soft wording. */
export const GET = tenantRoute<{ id: string }>(["academic_intel:read", "academic_intel:read_own_children", "academic_intel:read_self"], "core.academic_intelligence", async ({ url, ctx, svc, params }) => {
  const studentId = idOr404(params.id);
  // S13: a staff member outside the student's campus gets the same answer as for a student that does not exist. Parents and students are limited to their own family by the database.
  if (ctx.role !== "parent" && ctx.role !== "student" && !(await svc.sis.studentInScope(ctx.tenantId, ctx.userId, studentId))) throw new ApiError(404, "not_found");
  return json(await svc.academic.studentCompetencies(ctx, studentId, pickFilters(url, ["academic_session_id"]).academic_session_id));
});
