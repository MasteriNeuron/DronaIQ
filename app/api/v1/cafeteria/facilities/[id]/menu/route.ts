import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor, queryOf } from "@/lib/modules/cafeteria/http";

export const GET = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cafeteriaFor().menu(actorOf(ctx), params.id, queryOf(req))));
export const POST = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cafeteriaFor().setMenu(actorOf(ctx), params.id, await readJson(req))));
