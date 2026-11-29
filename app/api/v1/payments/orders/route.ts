import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, pageFrom, readJson } from "@/lib/api/errors";

const WHO = ["payments:gateway_manage", "payments:pay_own_children"] as const;

export const GET = tenantRoute(WHO, "core.payments_refunds", async ({ url, ctx, svc }) => json(await svc.payments.listOrders(ctx, pageFrom(url))));

/** A parent can start a payment only for their own linked child; office and accountants for any student in the school. */
export const POST = tenantRoute(WHO, "core.payments_refunds", async ({ req, ctx, svc }) => {
  // a parent's amount is always worked out by the server from the invoices (POST /payments/dues/pay), never typed in by the client
  if (ctx.role === "parent") throw new ApiError(403, "forbidden", "use /api/v1/payments/dues/pay to pay a child's fees");
  return json(await svc.payments.createOrder(ctx, await readJson(req)), 201);
});
