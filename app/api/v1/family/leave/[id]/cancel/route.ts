import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, familyFor } from "@/lib/modules/family/http";

export const POST = tenantRoute<{ id: string }>("attendance:read_own_children", "core.portals", async ({ ctx, params }) => json(await familyFor().leave.cancel(ctxOf(ctx), params.id)));
