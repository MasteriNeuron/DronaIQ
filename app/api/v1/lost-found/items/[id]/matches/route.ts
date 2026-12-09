import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLostFoundService } from "@/lib/modules/lost-found/service";

export const GET = tenantRoute<{ id: string }>("lost_found:manage", "core.campus_ops", async ({ ctx, params }) =>
  json({ items: await createLostFoundService(createAdminClient()).matches({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id) }));
