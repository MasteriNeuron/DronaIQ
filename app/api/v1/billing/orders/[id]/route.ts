import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const GET = tenantRoute<{ id: string }>("billing:read", "core.billing", async ({ ctx, svc, params }) => json(await svc.billing.orderStatus(ctx, params.id)));
