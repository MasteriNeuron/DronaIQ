import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor, optionalJson } from "@/lib/modules/alumni/advancement/http";

export const POST = tenantRoute<{ id: string }>(ALUMNI_PERM, PLUGIN, async ({ req, ctx, svc, params }) => {
  // S13: a student outside the caller's campus answers like a student that does not exist (this route is for staff; the database still checks the alumni duty)
  if (!uuid.safeParse(params.id).success || !(await svc.sis.studentInScope(ctx.tenantId, ctx.userId, params.id))) throw new ApiError(404, "not_found");
  return json(await alumniFor().fromStudent(actorOf(ctx), params.id, await optionalJson(req)));
});
