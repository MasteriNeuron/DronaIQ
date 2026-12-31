import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ALUMNI_PERM, PLUGIN, actorOf, alumniFor } from "@/lib/modules/alumni/advancement/http";

export const GET = tenantRoute<{ id: string }>(ALUMNI_PERM, PLUGIN, async ({ ctx, params }) => json(await alumniFor().profile(actorOf(ctx), params.id)));
export const PATCH = tenantRoute<{ id: string }>(ALUMNI_PERM, PLUGIN, async ({ req, ctx, params }) => json(await alumniFor().updateProfile(actorOf(ctx), params.id, await readJson(req))));
