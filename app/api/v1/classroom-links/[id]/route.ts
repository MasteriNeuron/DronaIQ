import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClassroomLinksService } from "@/lib/modules/classroom-links/service";

export const DELETE = tenantRoute<{ id: string }>("classroom:manage", "core.campus_ops", async ({ req, ctx, params }) =>
  json(await createClassroomLinksService(createAdminClient()).remove({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, extractAndHashClientIp(req))));
