import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, queryOf, teacherFor } from "@/lib/modules/teacher/http";

/** The teacher's own week, with cover given and received. */
export const GET = tenantRoute("timetable:read", "core.portals", async ({ req, ctx }) => json(await teacherFor().timetable(ctxOf(ctx), queryOf(req).date)));
