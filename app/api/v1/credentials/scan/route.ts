import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

/** Gate / class / punch machine. The verdict is always returned; "unknown" is a normal answer, not an error. */
export const POST = tenantRoute("credentials:scan", "core.campus_ops", async ({ req, ctx }) => {
  const out = await createCredentialsService(createAdminClient()).scan({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req));
  return json(out);
});
