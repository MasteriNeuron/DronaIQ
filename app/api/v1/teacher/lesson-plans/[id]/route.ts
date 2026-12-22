import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

/** Delete a draft. */
export const DELETE = tenantRoute<{ id: string }>("homework:manage", "core.portals", async ({ ctx, params }) => json(await teacherFor().plans.remove(ctxOf(ctx), params.id)));
