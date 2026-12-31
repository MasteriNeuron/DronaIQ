import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, teacherFor } from "@/lib/modules/teacher/http";

export const POST = tenantRoute<{ id: string }>("academics:manage", "core.portals", async ({ req, ctx, params }) => json(await teacherFor().plans.decide(ctxOf(ctx), params.id, await readJson(req))));
