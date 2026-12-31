import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor, queryOf } from "@/lib/modules/hostel/http";

export const GET = tenantRoute<{ id: string }>(HOSTEL_PERM, PLUGIN, async ({ req, ctx, params }) => json(await hostelFor().messRoster(actorOf(ctx), params.id, queryOf(req))));
