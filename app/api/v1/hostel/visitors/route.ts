import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HOSTEL_PERM, PLUGIN, actorOf, hostelFor, queryOf } from "@/lib/modules/hostel/http";

export const GET = tenantRoute(HOSTEL_PERM, PLUGIN, async ({ req, ctx }) => json(await hostelFor().visitors(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(HOSTEL_PERM, PLUGIN, async ({ req, ctx }) => json(await hostelFor().requestVisitor(actorOf(ctx), await readJson(req))));
