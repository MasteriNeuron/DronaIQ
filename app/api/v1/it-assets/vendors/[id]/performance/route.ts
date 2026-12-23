import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor } from "@/lib/modules/it-assets/http";

export const GET = tenantRoute<{ id: string }>(IT_PERM, PLUGIN, async ({ ctx, params }) => json(await itFor().vendorPerformance(actorOf(ctx), params.id)));
