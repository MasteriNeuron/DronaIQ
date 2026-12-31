import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor, queryOf } from "@/lib/modules/cafeteria/http";

export const GET = tenantRoute(CAFETERIA_PERM, PLUGIN, async ({ req, ctx }) => json(await cafeteriaFor().items(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(CAFETERIA_PERM, PLUGIN, async ({ req, ctx }) => json(await cafeteriaFor().saveItem(actorOf(ctx), await readJson(req))));
