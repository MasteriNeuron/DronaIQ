import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, integrationsFor, queryOf } from "@/lib/modules/integrations/http";

export const GET = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await integrationsFor().connections(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await integrationsFor().createConnection(actorOf(ctx), await readJson(req))));
