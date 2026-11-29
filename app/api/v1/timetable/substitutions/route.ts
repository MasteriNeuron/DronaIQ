import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

/** Substitution duty is staff-facing; parents and students use the timetable itself. */
export const GET = tenantRoute("timetable:read", "core.timetable", async ({ req, ctx }) => {
  if (ctx.role === "parent" || ctx.role === "student") throw new ApiError(403, "forbidden");
  const url = new URL(req.url);
  const svc = createTimetableService(createAdminClient());
  const items = await svc.listSubstitutions(ctx.tenantId, {
    date: url.searchParams.get("date") ?? undefined,
    substitute_staff_id: url.searchParams.get("substitute_staff_id") ?? undefined,
  });
  return json({ items });
});

export const POST = tenantRoute("timetable:manage", "core.timetable", async ({ req, ctx }) => {
    const svc = createTimetableService(createAdminClient());
    const created = await svc.createSubstitution(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
