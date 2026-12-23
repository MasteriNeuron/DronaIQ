import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor } from "@/lib/modules/alumni/advancement/http";

export const POST = tenantRoute<{ id: string }>(ALUMNI_PERM, PLUGIN, async ({ req, ctx, params }) => json(await alumniFor().reverseContribution(actorOf(ctx), params.id, await readJson(req))));
