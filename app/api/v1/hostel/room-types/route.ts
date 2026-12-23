import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor } from "@/lib/modules/hostel/http";

export const GET = tenantRoute(HOSTEL_PERM, PLUGIN, async ({ ctx }) => json(await hostelFor().roomTypes(actorOf(ctx))));
export const POST = tenantRoute(HOSTEL_PERM, PLUGIN, async ({ req, ctx }) => json(await hostelFor().setRoomType(actorOf(ctx), await readJson(req))));
