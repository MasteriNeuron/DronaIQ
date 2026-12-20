import { tenantRoute } from "@/lib/api/v1";
import { json, readJson, ApiError } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { id: string };
/** draft to active, active and suspended both ways, draft to closed. Closing a campus that ran needs a maker-checker request. */
export const POST = tenantRoute<P>("campus:manage", "core.multicampus", async ({ req, ctx, svc, params }) => {
  const body = S.campusStatusSchema.parse(await readJson(req));
  if (body.to === "closed") throw new ApiError(409, "closing_needs_a_request");
  await svc.multicampus.setStatus(ctx, params.id, body);
  return json({ ok: true });
});
