import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryService } from "@/lib/modules/library/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createLibraryService(createAdminClient());
  const items = await svc.listReservations(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    {
      book_id: url.searchParams.get("book_id") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    },
  );
  return json({ items });
  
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
