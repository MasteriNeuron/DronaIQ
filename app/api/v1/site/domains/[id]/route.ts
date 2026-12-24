import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { domainsService } from "@/lib/modules/site-domains/runtime";
import { removeDomain } from "@/lib/modules/site-domains/schemas";

/** Remove a domain (principal only). Its name is freed and, if it was the main address, the school returns to its platform address. */
export const DELETE = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const body = req.headers.get("content-length") && req.headers.get("content-length") !== "0" ? removeDomain.parse(await readJson(req)) : {};
  await domainsService().remove({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, (body as { reason?: string }).reason);
  return json({ ok: true });
});
