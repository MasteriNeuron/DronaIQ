import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createComplaintsService } from "@/lib/modules/complaints/service";

export const POST = tenantRoute<{ id: string }>("desk:submit", "core.campus_ops", async ({ req, ctx, params }) =>
  json(await createComplaintsService(createAdminClient()).changeStatus({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req), extractAndHashClientIp(req))));
