import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
/** Close a form to new posts (principal only). Past submissions and consent records are kept. */
export const POST = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) => {
  await createSiteFormsService(createAdminClient() as unknown as Rpc).retire({ tenantId: ctx.tenantId, userId: ctx.userId }, z.string().uuid().parse(params.id));
  return json({ ok: true });
});
