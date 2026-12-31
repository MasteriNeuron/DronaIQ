import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor } from "@/lib/modules/alumni/advancement/http";

export const GET = tenantRoute(ALUMNI_PERM, PLUGIN, async ({ ctx }) => json(await alumniFor().myHistory(actorOf(ctx))));
