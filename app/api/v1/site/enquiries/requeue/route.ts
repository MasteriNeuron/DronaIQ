import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
/** Put failed hand-offs back in the queue. Safe to repeat: the CRM event keeps its idempotency key. */
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ ctx }) =>
  json({ requeued: await createSiteFormsService(createAdminClient() as unknown as Rpc).requeueFailed({ tenantId: ctx.tenantId, userId: ctx.userId }) }));
