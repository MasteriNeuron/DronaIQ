import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, integrationsFor } from "@/lib/modules/integrations/http";

export const GET = tenantRoute(ADMIN_PERM, PLUGIN, async () => json(integrationsFor().catalogue()));
