import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

const WHO = ["payments:gateway_manage", "payments:pay_own_children"] as const;

/** Starts a Razorpay payment. The amount is computed from the child's invoices on the server; the body carries no amount. */
export const POST = tenantRoute(WHO, "core.payments_refunds", async ({ req, ctx, svc }) => json(await svc.dues.startPayment(ctx, await readJson(req)), 201));
