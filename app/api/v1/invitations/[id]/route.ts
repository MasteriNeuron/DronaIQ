import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const DELETE = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  await svc.staff.revokeInvitation({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id);
  return json({ ok: true });
});
