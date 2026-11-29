import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

/** Teaching load per teacher is a management view. */
export const GET = tenantRoute("timetable:manage", "core.timetable", async ({ req, ctx }) => {
  const sessionId = new URL(req.url).searchParams.get("academic_session_id");
  if (!sessionId) throw new ApiError(400, "invalid_request", "academic_session_id is required");
  return json(await createTimetableService(createAdminClient()).getWorkload(ctx.tenantId, sessionId));
});
