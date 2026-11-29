import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json, pageFrom, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("payments:refund_request", "core.payments_refunds", async ({ url, ctx, svc }) =>
  json(await svc.payments.listRefunds(ctx, filtersFrom(url, ["status"]), pageFrom(url))));

/** Checked against what was captured (including refunds already pending or approved). A principal then approves it. */
export const POST = tenantRoute("payments:refund_request", "core.payments_refunds", async ({ req, ctx, svc }) =>
  json(await svc.payments.requestRefund(ctx, await readJson(req)), 201));
