import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

export const GET = tenantRoute("credentials:manage", "core.campus_ops", async ({ url, ctx }) => {
  const items = await createCredentialsService(createAdminClient()).recentScans({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, Number(url.searchParams.get("limit") ?? 100) || 100);
  return json({ items });
});
