import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

const statusSchema = z.object({ status: z.enum(["registration_open", "completed"]) }).strict();

export const POST = tenantRoute<{ id: string }>("campus_life:record", "core.campus_life", async ({ req, ctx, params }) => {
  const { status } = statusSchema.parse(await readJson(req));
  const service = createActivitiesService(createAdminClient());
  return json(await service.setEventStatus(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    status,
  ));
});
