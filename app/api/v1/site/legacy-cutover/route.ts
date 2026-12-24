import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createLegacyCutoverService } from "@/lib/modules/site-assets/legacy";

const svc = () => createLegacyCutoverService(createAdminClient() as unknown as Rpc);

/** Principal only (enforced by the database): what is publicly reachable without an approved asset, and the history of cutover runs. */
export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) => {
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  const s = svc();
  return json({ inventory: await s.inventory(who), status: await s.status(who) });
});

/** Plan a cutover for this school (snapshots the files that would move). Nothing moves until it is executed. */
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) =>
  json({ run_id: await svc().plan({ tenantId: ctx.tenantId, userId: ctx.userId }) }));
