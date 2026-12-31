import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, supportFor } from "@/lib/modules/student-support/http";

export const GET = tenantRoute(SUPPORT_PERM, PLUGIN, async ({ ctx }) => json(await supportFor().duties(actorOf(ctx))));
export const POST = tenantRoute(SUPPORT_PERM, PLUGIN, async ({ req, ctx }) => json(await supportFor().assignDuty(actorOf(ctx), await readJson(req))));
