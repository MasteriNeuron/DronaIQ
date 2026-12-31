import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, optionalJson, supportFor } from "@/lib/modules/student-support/http";

export const GET = tenantRoute<{ id: string }>(SUPPORT_PERM, PLUGIN, async ({ ctx, params }) => json(await supportFor().plans(actorOf(ctx), params.id)));
export const POST = tenantRoute<{ id: string }>(SUPPORT_PERM, PLUGIN, async ({ req, ctx, params }) => json(await supportFor().createPlan(actorOf(ctx), params.id, await optionalJson(req))));
