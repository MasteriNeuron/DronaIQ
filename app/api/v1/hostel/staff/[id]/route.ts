import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor } from "@/lib/modules/hostel/http";

export const DELETE = tenantRoute<{ id: string }>(HOSTEL_PERM, PLUGIN, async ({ ctx, params }) => json(await hostelFor().endStaff(actorOf(ctx), params.id)));
