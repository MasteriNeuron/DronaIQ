import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute(["procurement:indent_create", "procurement:invoice_match"], "core.procurement", async ({ url, ctx, svc }) => misResponse(await svc.intel.vendors.list(ctx, Object.fromEntries(url.searchParams)), "vendors"));

export const POST = tenantRoute("procurement:indent_create", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.vendors.create(ctx, await readJson(req)), 201));
