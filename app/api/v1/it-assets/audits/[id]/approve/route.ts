import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor } from "@/lib/modules/it-assets/http";

export const POST = tenantRoute<{ id: string }>(IT_PERM, PLUGIN, async ({ ctx, params }) => json(await itFor().approveAudit(actorOf(ctx), params.id)));
