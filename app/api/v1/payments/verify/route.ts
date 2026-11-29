import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

const WHO = ["payments:gateway_manage", "payments:pay_own_children"] as const;

/** Razorpay Checkout return. Verifies the signature; reports "confirmed" only once the verified webhook has captured the payment. */
export const POST = tenantRoute(WHO, "core.payments_refunds", async ({ req, ctx, svc }) => json(await svc.dues.verifyCheckout(ctx, await readJson(req))));
