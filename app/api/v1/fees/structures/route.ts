import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";

export const GET = tenantRoute("fees:read", "core.fees", async ({ ctx }) => {
  const items = await createFeesService(createAdminClient()).listStructures(ctx.tenantId);
  return json({ items });
});

export const POST = tenantRoute("fees:manage", "core.fees", async ({ req, ctx }) => {
  const structure = await createFeesService(createAdminClient()).createStructure(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json({ structure }, 201);
});
