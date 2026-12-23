import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor } from "@/lib/modules/alumni/advancement/http";

export const POST = tenantRoute<{ id: string }>(ALUMNI_PERM, PLUGIN, async ({ ctx, params }) => json(await alumniFor().withdrawRequest(actorOf(ctx), params.id)));
