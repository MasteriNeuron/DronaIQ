import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

const idOf = (id: string) => { if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found"); return id; };

export const GET = tenantRoute<{ id: string }>("sis:read", "core.sis", async ({ ctx, svc, params }) => {
  // Module 20: a teacher also needs the campus this student is at (Module 28); the section rule is applied below as before.
  if (ctx.role === "teacher") await teacherFor().student(ctxOf(ctx), idOf(params.id));
  const row = await svc.sis.getStudentFor(ctx.tenantId, ctx.userId, idOf(params.id), ctx.role === "teacher" ? { assignedToUser: ctx.userId } : {});
  if (!row) throw new ApiError(404, "not_found");
  return json(row);
});

export const PATCH = tenantRoute<{ id: string }>("sis:write", "core.sis", async ({ req, ctx, svc, params }) => {
  // a student outside the caller's campus scope answers exactly like one that does not exist
  if (!(await svc.sis.studentInScope(ctx.tenantId, ctx.userId, idOf(params.id)))) throw new ApiError(404, "not_found");
  return json(await svc.sis.updateStudent({ tenantId: ctx.tenantId, userId: ctx.userId }, idOf(params.id), await readJson(req)));
});
