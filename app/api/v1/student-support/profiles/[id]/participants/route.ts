import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, supportFor } from "@/lib/modules/student-support/http";

export const PUT = tenantRoute<{ id: string }>(SUPPORT_PERM, PLUGIN, async ({ req, ctx, params }) => json(await supportFor().setParticipant(actorOf(ctx), params.id, await readJson(req))));
