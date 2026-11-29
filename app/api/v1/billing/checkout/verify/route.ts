import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Checkout return: verifies the signature. A plan is switched on only after the verified webhook captures the payment. */
export const POST = tenantRoute("billing:manage", "core.billing", async ({ req, ctx, svc }) => json(await svc.billing.verifyCheckout(ctx, await readJson(req))));
