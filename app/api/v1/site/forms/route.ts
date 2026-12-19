import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
import { saveFormInput } from "@/lib/modules/site-forms/schemas";
const svc = () => createSiteFormsService(createAdminClient() as unknown as Rpc);

/** Forms of this school with their draft and published versions. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) => json({ items: await svc().list({ tenantId: ctx.tenantId, userId: ctx.userId }) }));
/** Save the draft of a form (creates the form on first save). Publishing is a separate, principal-only step. */
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) =>
  json({ version_id: await svc().saveDraft({ tenantId: ctx.tenantId, userId: ctx.userId }, saveFormInput.parse(await readJson(req))) }, 201));
