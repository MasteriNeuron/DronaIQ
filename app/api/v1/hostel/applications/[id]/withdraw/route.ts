import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor } from "@/lib/modules/hostel/http";

export const POST = tenantRoute<{ id: string }>(HOSTEL_PERM, PLUGIN, async ({ ctx, params }) => json(await hostelFor().withdrawApplication(actorOf(ctx), params.id)));
