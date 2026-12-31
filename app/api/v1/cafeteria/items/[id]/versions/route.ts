import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor } from "@/lib/modules/cafeteria/http";

export const GET = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ ctx, params }) => json(await cafeteriaFor().itemVersions(actorOf(ctx), params.id)));
