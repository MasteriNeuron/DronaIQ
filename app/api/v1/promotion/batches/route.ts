import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createPromotionService } from "@/lib/modules/promotion/service";

export const GET = tenantRoute("promotion:read", "core.promotion", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createPromotionService(createAdminClient());
    const items = await svc.listBatches(ctx.tenantId, {
      from_session_id: url.searchParams.get("from_session_id") ?? undefined,
      to_session_id: url.searchParams.get("to_session_id") ?? undefined,
    });
    return json({ items });
});
