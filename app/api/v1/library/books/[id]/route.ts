import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryService } from "@/lib/modules/library/service";

export const PATCH = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createLibraryService(createAdminClient());
  return json(
    await svc.updateBook(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      await readJson(req),
      extractAndHashClientIp(req),
    ),
  );
  
});
