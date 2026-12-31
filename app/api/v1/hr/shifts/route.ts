import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const GET = tenantRoute("hr:staff", "core.hr", async ({ ctx }) => {
  const svc = createHrService(createAdminClient());
  return json({ items: await svc.listShifts(ctx.tenantId) });
});

export const POST = tenantRoute("hr:office", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const shift = await svc.createShift(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(shift, 201);
});
