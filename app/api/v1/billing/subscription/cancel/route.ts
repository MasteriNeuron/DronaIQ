import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Records a cancellation. Paid access runs to the end of the period; no school data is deleted. */
export const POST = tenantRoute("billing:manage", "core.billing", async ({ req, ctx, svc }) => json(await svc.billing.cancel(ctx, await readJson(req).catch(() => ({})))));
