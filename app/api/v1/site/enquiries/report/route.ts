import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
import { reportRange } from "@/lib/modules/site-forms/schemas";
/** Counts by source, campaign and delivery state for a date range (at most a year). No personal data. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ url, ctx }) => {
  const r = reportRange.parse({ from: url.searchParams.get("from"), to: url.searchParams.get("to") });
  return json(await createSiteFormsService(createAdminClient() as unknown as Rpc).report({ tenantId: ctx.tenantId, userId: ctx.userId }, r.from, r.to));
});
