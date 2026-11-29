import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

/** One click: student + guardian (sibling-aware) + enrolment, atomically. A retry returns the same student. */
export const POST = tenantRoute<{ id: string }>("admissions:enroll", "core.admissions_enroll", async ({ req, ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  const r = await svc.admissions.enroll({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, await readJson(req));
  return json(r, r.idempotent ? 200 : 201);
});
