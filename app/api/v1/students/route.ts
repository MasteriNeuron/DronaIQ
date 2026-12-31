import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json, pageFrom, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("sis:read", "core.sis", async ({ url, ctx, svc }) =>
  json(await svc.sis.listStudentsFor(
    ctx.tenantId,
    ctx.userId,
    filtersFrom(url, ["academic_session_id", "class_id", "section_id", "status", "apaar_status", "q", "campus_id"]),
    pageFrom(url),
    ctx.role === "teacher" ? { assignedToUser: ctx.userId } : {},
  )));

/** Atomic admission: student + primary guardian (reusing an existing sibling guardian) + first enrollment. APAAR is never required. */
export const POST = tenantRoute("sis:write", "core.sis", async ({ req, ctx, svc }) =>
  json(await svc.sis.createStudent({ tenantId: ctx.tenantId, userId: ctx.userId }, await readJson(req)), 201));
