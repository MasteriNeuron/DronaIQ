import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CAFETERIA_PERM, PLUGIN, actorOf, cafeteriaFor } from "@/lib/modules/cafeteria/http";

export const DELETE = tenantRoute<{ id: string; docId: string }>(CAFETERIA_PERM, PLUGIN, async ({ ctx, params }) => json(await cafeteriaFor().unlinkDocument(actorOf(ctx), params.id, params.docId)));
