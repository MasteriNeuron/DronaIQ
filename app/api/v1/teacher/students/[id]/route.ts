import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

/** The basic record of one student the teacher teaches, at a campus the teacher works at. */
export const GET = tenantRoute<{ id: string }>("sis:read", "core.portals", async ({ ctx, params }) => json(await teacherFor().student(ctxOf(ctx), params.id)));
