import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

/** POST { subject_type: "student" | "staff", subject_ids: uuid[] (max 500), valid_to? } gives everyone without a live card one. */
export const POST = tenantRoute("credentials:manage", "core.campus_ops", async ({ req, ctx }) => {
  const out = await createCredentialsService(createAdminClient()).issueMany({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req), extractAndHashClientIp(req));
  return json(out, 201);
});
