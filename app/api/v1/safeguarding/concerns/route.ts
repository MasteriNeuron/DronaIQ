import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, supportFor } from "@/lib/modules/student-support/http";

export const POST = tenantRoute(SUPPORT_PERM, PLUGIN, async ({ req, ctx }) => json(await supportFor().submitConcern(actorOf(ctx), await readJson(req))));
