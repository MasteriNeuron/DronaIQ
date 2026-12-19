import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

/** Counts of what exists, is live, awaits approval or has expired. The list of REQUIRED items belongs to Module 37 and is not applied here. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) =>
  json(await createSitePublishingService(createAdminClient() as unknown as Rpc).disclosureStatus({ tenantId: ctx.tenantId, userId: ctx.userId })));
