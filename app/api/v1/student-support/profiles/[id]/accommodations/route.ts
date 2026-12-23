import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, supportFor } from "@/lib/modules/student-support/http";

export const GET = tenantRoute<{ id: string }>(SUPPORT_PERM, PLUGIN, async ({ ctx, params }) => json(await supportFor().accommodations(actorOf(ctx), params.id)));
export const POST = tenantRoute<{ id: string }>(SUPPORT_PERM, PLUGIN, async ({ req, ctx, params }) => json(await supportFor().requestAccommodation(actorOf(ctx), params.id, await readJson(req))));
