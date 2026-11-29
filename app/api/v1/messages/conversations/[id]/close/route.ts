import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const POST = tenantRoute<{ id: string }>(["messaging:participate", "messaging:moderate"], "core.messaging", async ({ ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  return json(await svc.messaging.close(ctx, params.id));
});
