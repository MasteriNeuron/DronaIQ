import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor, optionalJson } from "@/lib/modules/alumni/advancement/http";

export const POST = tenantRoute<{ id: string }>(ALUMNI_PERM, PLUGIN, async ({ req, ctx, params }) => json(await alumniFor().endMentorship(actorOf(ctx), params.id, await optionalJson(req))));
