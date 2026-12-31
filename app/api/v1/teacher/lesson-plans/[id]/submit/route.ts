import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

export const POST = tenantRoute<{ id: string }>("homework:manage", "core.portals", async ({ ctx, params }) => json(await teacherFor().plans.submit(ctxOf(ctx), params.id)));
