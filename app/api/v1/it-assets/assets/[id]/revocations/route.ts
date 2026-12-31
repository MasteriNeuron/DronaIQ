import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor } from "@/lib/modules/it-assets/http";

export const POST = tenantRoute<{ id: string }>(IT_PERM, PLUGIN, async ({ req, ctx, params }) => json(await itFor().requestRevocation(actorOf(ctx), params.id, await readJson(req))));
