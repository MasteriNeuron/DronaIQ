import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { domainsService } from "@/lib/modules/site-domains/runtime";

/** Safe recovery: sends a failed, suspended or lapsed domain back to the step it failed at. One retry a minute. */
export const POST = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) =>
  json({ status: await domainsService().retry({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id) }));
