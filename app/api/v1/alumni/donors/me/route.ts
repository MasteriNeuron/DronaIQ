import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor } from "@/lib/modules/alumni/advancement/http";

export const PUT = tenantRoute(ALUMNI_PERM, PLUGIN, async ({ req, ctx }) => json(await alumniFor().setDonorPreference(actorOf(ctx), await readJson(req))));
