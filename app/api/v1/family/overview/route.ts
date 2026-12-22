import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, familyFor, queryParam } from "@/lib/modules/family/http";

/** One child's overview. The database checks the link (and any custody or access rule) on every call; the id in the URL grants nothing by itself. */
export const GET = tenantRoute("portal:read", "core.portals", async ({ req, ctx }) => json(await familyFor().overview(ctxOf(ctx), queryParam(req, "student_id") ?? "")));
