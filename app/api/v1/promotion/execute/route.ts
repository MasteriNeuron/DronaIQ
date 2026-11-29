import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createPromotionService } from "@/lib/modules/promotion/service";

export const POST = tenantRoute("promotion:execute", "core.promotion", async ({ req, ctx }) => {
    const svc = createPromotionService(createAdminClient());
    const result = await svc.execute(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(result, 201);
});
