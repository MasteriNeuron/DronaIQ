import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { domainsService } from "@/lib/modules/site-domains/runtime";
import { registerDomain } from "@/lib/modules/site-domains/schemas";

/** Domains of this school with status, renewal state and, while unproven, the DNS record to publish. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) => json({ items: await domainsService().list({ tenantId: ctx.tenantId, userId: ctx.userId }) }));
/** Register a domain (principal only). Returns the DNS TXT record that proves ownership. */
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) =>
  json(await domainsService().register({ tenantId: ctx.tenantId, userId: ctx.userId }, registerDomain.parse(await readJson(req)).hostname), 201));
