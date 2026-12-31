import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor } from "@/lib/modules/alumni/advancement/http";

export const GET = tenantRoute(ALUMNI_PERM, PLUGIN, async ({ ctx }) => json(await alumniFor().me(actorOf(ctx))));
export const PATCH = tenantRoute(ALUMNI_PERM, PLUGIN, async ({ req, ctx }) => json(await alumniFor().updateMe(actorOf(ctx), await readJson(req))));
