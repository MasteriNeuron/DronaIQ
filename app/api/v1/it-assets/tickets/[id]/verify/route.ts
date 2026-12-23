import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor, optionalJson } from "@/lib/modules/it-assets/http";

export const POST = tenantRoute<{ id: string }>(IT_PERM, PLUGIN, async ({ req, ctx, params }) => json(await itFor().verifyTicket(actorOf(ctx), params.id, await optionalJson(req))));
