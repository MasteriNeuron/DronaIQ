import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, queryOf, teacherFor } from "@/lib/modules/teacher/http";

/** The school office: plans teachers sent for review, within the office's campus scope. */
export const GET = tenantRoute("academics:manage", "core.portals", async ({ req, ctx }) => json(await teacherFor().plans.review(ctxOf(ctx), queryOf(req))));
