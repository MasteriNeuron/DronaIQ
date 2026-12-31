import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor } from "@/lib/modules/it-assets/http";

export const GET = tenantRoute(IT_PERM, PLUGIN, async ({ ctx }) => json(await itFor().dashboard(actorOf(ctx))));
