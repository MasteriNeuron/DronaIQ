import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("finance:reconcile", "core.reconciliation", async ({ ctx, svc }) => json(await svc.finance.bank.list(ctx)));

export const POST = tenantRoute("finance:coa_manage", "core.reconciliation", async ({ req, ctx, svc }) => json(await svc.finance.bank.create(ctx, await readJson(req)), 201));
