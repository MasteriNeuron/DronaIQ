import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, familyFor, queryParam } from "@/lib/modules/family/http";

/** The school's queue: leave requests for children the person may review (their campus, or their own class). */
export const GET = tenantRoute("attendance:mark", "core.portals", async ({ req, ctx }) => json(await familyFor().leave.review(ctxOf(ctx), queryParam(req, "status") ?? undefined)));
