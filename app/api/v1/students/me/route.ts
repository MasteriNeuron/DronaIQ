import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";

export const GET = tenantRoute("sis:read_self", "core.sis", async ({ ctx, svc }) => {
  const me = await svc.sis.myStudentRecord(ctx.tenantId, ctx.userId);
  if (!me) throw new ApiError(404, "not_found");
  return json(me);
});
