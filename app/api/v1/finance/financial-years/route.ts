import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ ctx, svc }) => json(await svc.finance.years.list(ctx)));

export const POST = tenantRoute("finance:coa_manage", "core.accounting", async ({ req, ctx, svc }) => json(await svc.finance.years.create(ctx, await readJson(req)), 201));
