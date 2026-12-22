import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryService } from "@/lib/modules/library/service";
import { deskCtx, deskFor, queryOf } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  return json(await deskFor(req).reservations(deskCtx(ctx), queryOf(req)));
});

export const POST = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const svc = createLibraryService(createAdminClient());
  const created = await svc.createReservation(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
