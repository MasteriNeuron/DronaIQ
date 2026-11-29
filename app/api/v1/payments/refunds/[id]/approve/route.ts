import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const POST = tenantRoute<{ id: string }>("payments:refund_approve", "core.payments_refunds", async ({ ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  return json(await svc.payments.approveRefund(ctx, params.id));
});
