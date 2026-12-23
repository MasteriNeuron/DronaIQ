import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor, optionalJson } from "@/lib/modules/cafeteria/http";

export const POST = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cafeteriaFor().completeRefund(actorOf(ctx), params.id, await optionalJson(req))));
