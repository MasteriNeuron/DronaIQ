import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor, queryOf } from "@/lib/modules/cafeteria/http";

export const GET = tenantRoute<{ kind: string }>(CAFETERIA_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cafeteriaFor().report(actorOf(ctx), params.kind, queryOf(req))));
