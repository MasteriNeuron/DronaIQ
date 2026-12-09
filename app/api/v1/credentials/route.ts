import { tenantRoute } from "@/lib/api/v1";
import { json, readJson, ApiError } from "@/lib/api/errors";
import type { TenantContext } from "@/lib/auth/rbac";
import { extractAndHashClientIp, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";

const actorOf = (ctx: TenantContext): CampusOpsActor => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

/** GET ?subject_type=student&subject_id=<uuid> lists the cards a person has had. */
export const GET = tenantRoute("credentials:manage", "core.campus_ops", async ({ url, ctx }) => {
  const type = url.searchParams.get("subject_type"), id = url.searchParams.get("subject_id");
  if (!type || !id) throw new ApiError(400, "invalid_request");
  const items = await createCredentialsService(createAdminClient()).listForSubject(actorOf(ctx), type, id);
  return json({ items });
});

export const POST = tenantRoute("credentials:manage", "core.campus_ops", async ({ req, ctx }) => {
  const created = await createCredentialsService(createAdminClient()).issue(actorOf(ctx), await readJson(req), extractAndHashClientIp(req));
  return json(created, 201);
});
