import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniService } from "@/lib/modules/alumni/service";

/** POST { status: "verified" | "rejected", student_id? } */
export const POST = tenantRoute<{ id: string }>("alumni:manage", "core.campus_ops", async ({ req, ctx, params }) =>
  json(await createAlumniService(createAdminClient()).review({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req), extractAndHashClientIp(req))));
