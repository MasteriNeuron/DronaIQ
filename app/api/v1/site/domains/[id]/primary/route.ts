import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { domainsService } from "@/lib/modules/site-domains/runtime";

/** Make an active domain the school's main address; other active domains redirect to it. */
export const POST = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) => {
  await domainsService().setPrimary({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id);
  return json({ ok: true });
});
