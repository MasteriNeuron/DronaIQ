import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, integrationsFor } from "@/lib/modules/integrations/http";

export const POST = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req }) => json(integrationsFor().previewMapping(await readJson(req))));
