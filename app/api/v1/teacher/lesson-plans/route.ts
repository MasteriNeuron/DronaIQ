import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, queryOf, teacherFor } from "@/lib/modules/teacher/http";

export const GET = tenantRoute("homework:manage", "core.portals", async ({ req, ctx }) => json(await teacherFor().plans.list(ctxOf(ctx), queryOf(req))));

/** Create a draft (no id) or edit a draft or returned plan (with id and the version you last saw). */
export const POST = tenantRoute("homework:manage", "core.portals", async ({ req, ctx }) => json(await teacherFor().plans.save(ctxOf(ctx), await readJson(req)), 201));
