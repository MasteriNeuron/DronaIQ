import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

const idOf = (id: string) => { if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found"); return id; };

export const GET = tenantRoute<{ id: string }>("admissions:manage", "core.admissions_enroll", async ({ ctx, svc, params }) => {
  const row = await svc.admissions.get(ctx.tenantId, idOf(params.id));
  if (!row) throw new ApiError(404, "not_found");
  return json(row);
});

/** Screening status, document verification checklist and fee status. Enrolment itself is only done through /enroll. */
export const PATCH = tenantRoute<{ id: string }>("admissions:manage", "core.admissions_enroll", async ({ req, ctx, svc, params }) =>
  json(await svc.admissions.update({ tenantId: ctx.tenantId, userId: ctx.userId }, idOf(params.id), await readJson(req))));
