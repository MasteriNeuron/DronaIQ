import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor } from "@/lib/modules/compliance/http";

export const GET = tenantRoute(CMP_PERM, PLUGIN, async ({ ctx }) => json(await cmpFor().adoptions(actorOf(ctx))));
