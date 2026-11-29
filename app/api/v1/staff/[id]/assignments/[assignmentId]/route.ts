import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const DELETE = tenantRoute<{ id: string; assignmentId: string }>("academics:manage", "core.academics", async ({ ctx, svc, params }) => {
  if (!uuid.safeParse(params.assignmentId).success) throw new ApiError(404, "not_found");
  await svc.staff.unassign({ tenantId: ctx.tenantId, userId: ctx.userId }, params.assignmentId);
  return json({ ok: true });
});
