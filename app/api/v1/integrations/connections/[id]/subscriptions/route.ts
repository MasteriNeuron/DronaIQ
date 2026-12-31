import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, integrationsFor } from "@/lib/modules/integrations/http";

export const GET = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ ctx, params }) => json(await integrationsFor().subscriptions(actorOf(ctx), params.id)));
export const POST = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ req, ctx, params }) => json(await integrationsFor().createSubscription(actorOf(ctx), params.id, await readJson(req))));
