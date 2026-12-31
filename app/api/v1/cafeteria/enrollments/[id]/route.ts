import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor } from "@/lib/modules/cafeteria/http";

export const PATCH = tenantRoute<{ id: string }>(CAFETERIA_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cafeteriaFor().changeEnrollment(actorOf(ctx), params.id, await readJson(req))));
