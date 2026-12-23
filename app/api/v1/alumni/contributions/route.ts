import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor, queryOf } from "@/lib/modules/alumni/advancement/http";

export const GET = tenantRoute(ALUMNI_PERM, PLUGIN, async ({ req, ctx }) => json(await alumniFor().contributions(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(ALUMNI_PERM, PLUGIN, async ({ req, ctx }) => json(await alumniFor().recordContribution(actorOf(ctx), await readJson(req))));
