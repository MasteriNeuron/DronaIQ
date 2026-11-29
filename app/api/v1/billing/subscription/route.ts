import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

/** This school's plan, status, dates, payments and invoices. The school comes from the session, never from the request. */
export const GET = tenantRoute("billing:read", "core.billing", async ({ ctx, svc }) => json(await svc.billing.subscription(ctx)));
