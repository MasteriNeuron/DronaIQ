import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createComplaintsService } from "@/lib/modules/complaints/service";

export const GET = tenantRoute("desk:manage", "core.campus_ops", async ({ ctx }) =>
  json({ items: await createComplaintsService(createAdminClient()).overdue({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }) }));
