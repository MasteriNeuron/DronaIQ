import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor } from "@/lib/modules/cafeteria/http";

export const GET = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ ctx, params }) => json(await cafeteriaFor().documents(actorOf(ctx), params.id)));
export const POST = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cafeteriaFor().linkDocument(actorOf(ctx), params.id, await readJson(req))));
