import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryService } from "@/lib/modules/library/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createLibraryService(createAdminClient());
  const items = await svc.searchBooks({ tenantId: ctx.tenantId, userId: ctx.userId }, {
    q: url.searchParams.get("q") ?? undefined,
    category: url.searchParams.get("category") ?? undefined,
    limit: Number(url.searchParams.get("limit") ?? 50) || 50,
    offset: Number(url.searchParams.get("offset") ?? 0) || 0,
    campus_id: url.searchParams.get("campus_id") ?? undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  const svc = createLibraryService(createAdminClient());
  // The campus is chosen beside the book fields (a person who works at several campuses must say which one); the book schema itself stays strict.
  const { campus_id: campusId, ...book } = (await readJson(req)) as Record<string, unknown> & { campus_id?: string | null };
  const created = await svc.createBook(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    book,
    extractAndHashClientIp(req),
    campusId ?? null,
  );
  return json(created, 201);
  
});
