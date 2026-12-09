import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createComplaintsService } from "@/lib/modules/complaints/service";

export const GET = tenantRoute<{ id: string }>("desk:submit", "core.campus_ops", async ({ ctx, params }) =>
  json(await createComplaintsService(createAdminClient()).get({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id)));
