import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor, queryOf } from "@/lib/modules/alumni/advancement/http";

export const GET = tenantRoute<{ kind: string }>(ALUMNI_PERM, PLUGIN, async ({ req, ctx, params }) => json(await alumniFor().report(actorOf(ctx), params.kind, queryOf(req))));
