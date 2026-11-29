import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Runs the deterministic matcher. Anything that is not an exact match becomes an exception for a person. */
export const POST = tenantRoute("finance:reconcile", "core.reconciliation", async ({ req, ctx, svc }) => json(await svc.finance.reconciliation.match(ctx, await readJson(req))));
