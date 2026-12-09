import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

/** PUT { photo_storage_key } (a key from the media upload flow, or null to clear) sets the photo printed on this card. */
export const PUT = tenantRoute<{ id: string }>("credentials:manage", "core.campus_ops", async ({ req, ctx, params }) => {
  const row = await createCredentialsService(createAdminClient()).setPhoto({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req), extractAndHashClientIp(req));
  return json(row);
});
