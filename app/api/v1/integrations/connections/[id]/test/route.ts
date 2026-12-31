import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, integrationsFor } from "@/lib/modules/integrations/http";

export const POST = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ ctx, params }) => json(await integrationsFor().testConnection(actorOf(ctx), params.id)));
