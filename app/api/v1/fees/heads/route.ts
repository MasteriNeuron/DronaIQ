import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";

export const GET = tenantRoute("fees:read", "core.fees", async ({ ctx }) => {
  const items = await createFeesService(createAdminClient()).listHeads(ctx.tenantId);
  return json({ items });
});

export const POST = tenantRoute("fees:manage", "core.fees", async ({ req, ctx }) => {
  const head = await createFeesService(createAdminClient()).createHead(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json({ head }, 201);
});
