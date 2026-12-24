import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
/** Is the hand-off to the Admissions CRM keeping up: counts by state, the oldest waiting enquiry, dead-lettered events. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) =>
  json(await createSiteFormsService(createAdminClient() as unknown as Rpc).health({ tenantId: ctx.tenantId, userId: ctx.userId })));
