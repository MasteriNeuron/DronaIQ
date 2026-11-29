import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

const WHO = ["payments:gateway_manage", "payments:pay_own_children"] as const;

export const GET = tenantRoute<{ id: string }>(WHO, "core.payments_refunds", async ({ ctx, svc, params }) => json(await svc.dues.orderStatus(ctx, params.id)));
