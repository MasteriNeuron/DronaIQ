import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteAnalyticsService } from "@/lib/modules/site-analytics/service";
import { rangeQuery } from "@/lib/modules/site-analytics/schemas";

/** Page views, unique visitors and events for a date range (at most a year), as totals and per day. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ url, ctx }) => {
  const q = rangeQuery.parse(Object.fromEntries(url.searchParams));
  return json(await createSiteAnalyticsService(createAdminClient() as unknown as Rpc).summary({ tenantId: ctx.tenantId, userId: ctx.userId }, q.from, q.to));
});
