import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, integrationsFor, queryOf } from "@/lib/modules/integrations/http";

export const GET = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await integrationsFor().deliveries(actorOf(ctx), queryOf(req))));
