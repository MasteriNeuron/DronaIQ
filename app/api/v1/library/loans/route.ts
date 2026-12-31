import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryService } from "@/lib/modules/library/service";
import { deskCtx, deskFor, queryOf } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createLibraryService(createAdminClient());
  const actor = { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };

  if (url.searchParams.get("format") === "csv") {
    const csv = await svc.exportOverdueCsv(actor);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="library-overdue.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  // Role-aware read model (office: their campuses; teacher: their own; student and parent: their own and their children's), with search and paging.
  return json(await deskFor(req).loans(deskCtx(ctx), queryOf(req)));
});

export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  const svc = createLibraryService(createAdminClient());
  const result = await svc.issueLoan(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(result, 201);
  
});
