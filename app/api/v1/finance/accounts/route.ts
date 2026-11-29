import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ ctx, svc }) => json(await svc.finance.accounts.list(ctx)));

export const POST = tenantRoute("finance:coa_manage", "core.accounting", async ({ req, ctx, svc }) => json(await svc.finance.accounts.create(ctx, await readJson(req)), 201));

export const PATCH = tenantRoute("finance:coa_manage", "core.accounting", async ({ req, ctx, svc }) => json(await svc.finance.accounts.update(ctx, await readJson(req))));
