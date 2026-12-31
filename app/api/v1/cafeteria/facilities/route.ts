import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor } from "@/lib/modules/cafeteria/http";

export const GET = tenantRoute(CAFETERIA_PERM, PLUGIN, async ({ ctx }) => json(await cafeteriaFor().facilities(actorOf(ctx))));
export const POST = tenantRoute(CAFETERIA_PERM, PLUGIN, async ({ req, ctx }) => json(await cafeteriaFor().saveFacility(actorOf(ctx), await readJson(req))));
