import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** CSV text or JSON lines. The same file (by SHA-256) cannot be imported twice. */
export const POST = tenantRoute("finance:reconcile", "core.reconciliation", async ({ req, ctx, svc }) => json(await svc.finance.reconciliation.import(ctx, await readJson(req)), 201));
