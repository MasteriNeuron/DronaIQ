import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor } from "@/lib/modules/hostel/http";

export const GET = tenantRoute<{ id: string }>(HOSTEL_PERM, PLUGIN, async ({ ctx, params }) => json(await hostelFor().hostel(actorOf(ctx), params.id)));
export const PATCH = tenantRoute<{ id: string }>(HOSTEL_PERM, PLUGIN, async ({ req, ctx, params }) => json(await hostelFor().updateHostel(actorOf(ctx), params.id, await readJson(req))));
