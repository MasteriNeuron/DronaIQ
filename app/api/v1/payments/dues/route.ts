import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

const WHO = ["payments:gateway_manage", "payments:pay_own_children"] as const;

/** Itemized fee dues for one child. A parent gets only their own linked children; anything else is a 404. */
export const GET = tenantRoute(WHO, "core.payments_refunds", async ({ url, ctx, svc }) => json(await svc.dues.listDues(ctx, url.searchParams.get("student_id"))));
