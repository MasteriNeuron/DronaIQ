import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, supportFor } from "@/lib/modules/student-support/http";

export const GET = tenantRoute(SUPPORT_PERM, PLUGIN, async ({ ctx }) => json(await supportFor().pendingBreakGlass(actorOf(ctx))));
