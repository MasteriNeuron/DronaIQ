import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

/** PATCH { status: "revoked" | "lost" } */
export const PATCH = tenantRoute<{ id: string }>("credentials:manage", "core.campus_ops", async ({ req, ctx, params }) => {
  const row = await createCredentialsService(createAdminClient()).setStatus({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req), extractAndHashClientIp(req));
  return json(row);
});
