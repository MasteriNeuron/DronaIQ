import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

const requestSchema = z.object({ participation_id: z.string().uuid() }).strict();

export const POST = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  const { participation_id } = requestSchema.parse(await readJson(req));
  const service = createActivitiesService(createAdminClient());
  return json(await service.requestEventCertificate(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    participation_id,
  ), 201);
});
