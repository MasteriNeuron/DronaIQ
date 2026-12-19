import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteAnalyticsService } from "@/lib/modules/site-analytics/service";
import { settingsInput } from "@/lib/modules/site-analytics/schemas";
const svc = () => createSiteAnalyticsService(createAdminClient() as unknown as Rpc);

export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) => json(await svc().settings({ tenantId: ctx.tenantId, userId: ctx.userId })));
/** Principal only: off, aggregate only, or only with visitor consent; and how long counters are kept (30 to 730 days). */
export const PUT = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) => {
  const i = settingsInput.parse(await readJson(req));
  await svc().setSettings({ tenantId: ctx.tenantId, userId: ctx.userId }, i.mode, i.retention_days);
  return json({ ok: true });
});
