import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor, optionalJson } from "@/lib/modules/hostel/http";

export const POST = tenantRoute<{ id: string }>(HOSTEL_PERM, PLUGIN, async ({ req, ctx, params }) => json(await hostelFor().generateBeds(actorOf(ctx), params.id, await optionalJson(req))));
