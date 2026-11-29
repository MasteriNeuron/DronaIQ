import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Starts a DronaIQ subscription payment. The body names a plan and interval; the amount is worked out on the server. */
export const POST = tenantRoute("billing:manage", "core.billing", async ({ req, ctx, svc }) => json(await svc.billing.createOrder(ctx, await readJson(req)), 201));
