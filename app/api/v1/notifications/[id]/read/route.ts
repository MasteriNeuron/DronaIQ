import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

/** Only ever touches the caller's own notification. */
export const POST = tenantRoute<{ id: string }>("notifications:read", "core.messaging", async ({ ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  await svc.messaging.notifications.markRead(ctx, params.id);
  return json({ ok: true });
});
