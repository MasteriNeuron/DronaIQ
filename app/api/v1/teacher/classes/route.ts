import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

/** The sections this teacher is assigned to, with subjects and student counts. */
export const GET = tenantRoute("portal:read", "core.portals", async ({ ctx }) => json(await teacherFor().classes(ctxOf(ctx))));
