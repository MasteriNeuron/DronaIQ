import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor, queryOf } from "@/lib/modules/hostel/http";

export const GET = tenantRoute(HOSTEL_PERM, PLUGIN, async ({ req, ctx }) => json(await hostelFor().allocations(actorOf(ctx), queryOf(req))));
