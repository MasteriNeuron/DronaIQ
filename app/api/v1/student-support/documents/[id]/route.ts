import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, supportFor } from "@/lib/modules/student-support/http";

export const DELETE = tenantRoute<{ id: string }>(SUPPORT_PERM, PLUGIN, async ({ ctx, params }) => json(await supportFor().unlinkSupportDocument(actorOf(ctx), params.id)));
