import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

/** PUT { logo_storage_key } (a key from the media upload flow, or null to remove) sets the school logo printed on cards. */
export const PUT = tenantRoute("credentials:manage", "core.campus_ops", async ({ req, ctx }) =>
  json(await createCredentialsService(createAdminClient()).setLogo({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req), extractAndHashClientIp(req))));
