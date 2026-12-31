import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteAnalyticsService } from "@/lib/modules/site-analytics/service";
import { topQuery } from "@/lib/modules/site-analytics/schemas";

/** Top pages, referrers, campaigns, events or device classes for a date range. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ url, ctx }) => {
  const q = topQuery.parse(Object.fromEntries(url.searchParams));
  return json({ items: await createSiteAnalyticsService(createAdminClient() as unknown as Rpc).top({ tenantId: ctx.tenantId, userId: ctx.userId }, q.dimension, q.from, q.to, q.limit) });
});
