import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

/** Marks-entry progress for the subjects and sections this teacher teaches. Entering marks stays in /api/v1/exams. */
export const GET = tenantRoute("exams:marks_read", "core.portals", async ({ ctx }) => json(await teacherFor().marksStatus(ctxOf(ctx))));
