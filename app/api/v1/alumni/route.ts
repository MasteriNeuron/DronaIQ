import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniService } from "@/lib/modules/alumni/service";

export const GET = tenantRoute("alumni:manage", "core.campus_ops", async ({ url, ctx }) => {
  const g = (k: string) => url.searchParams.get(k) ?? undefined;
  const items = await createAlumniService(createAdminClient()).list({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, { status: g("status"), passing_year: Number(g("passing_year")) || undefined, q: g("q"), limit: Number(g("limit")) || undefined, offset: Number(g("offset")) || undefined });
  return json({ items });
});
