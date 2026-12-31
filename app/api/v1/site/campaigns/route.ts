import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
import { campaignInput } from "@/lib/modules/site-forms/schemas";
const svc = () => createSiteFormsService(createAdminClient() as unknown as Rpc);
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) => json({ items: await svc().campaigns({ tenantId: ctx.tenantId, userId: ctx.userId }) }));
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) =>
  json({ id: await svc().saveCampaign({ tenantId: ctx.tenantId, userId: ctx.userId }, campaignInput.parse(await readJson(req))) }, 201));
