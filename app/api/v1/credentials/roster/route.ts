import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

/** GET ?kind=student&class_id=<uuid>[&section_id=<uuid>] or ?kind=staff: people with their card and photo status. */
export const GET = tenantRoute("credentials:manage", "core.campus_ops", async ({ url, ctx }) => {
  const q = url.searchParams;
  const items = await createCredentialsService(createAdminClient()).roster({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, { kind: q.get("kind"), class_id: q.get("class_id"), section_id: q.get("section_id") });
  return json({ items });
});
