import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN } from "@/lib/modules/workflow/http";
import { TEMPLATES } from "@/lib/modules/workflow/templates";

export const GET = tenantRoute(ADMIN_PERM, PLUGIN, async () => json({ templates: TEMPLATES }));
