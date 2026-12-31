import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { domainsService } from "@/lib/modules/site-domains/runtime";

/** Every status change of one domain, oldest first. */
export const GET = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) =>
  json({ items: await domainsService().history({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id) }));
