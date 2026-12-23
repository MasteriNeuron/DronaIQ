import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor } from "@/lib/modules/hostel/http";

export const GET = tenantRoute(HOSTEL_PERM, PLUGIN, async ({ ctx }) => json(await hostelFor().dashboard(actorOf(ctx))));
