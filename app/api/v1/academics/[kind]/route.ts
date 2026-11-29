import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom, json, pageFrom, readJson } from "@/lib/api/errors";
import { KIND_BY_SEGMENT } from "@/lib/modules/academics/schemas";

const kindOf = (segment: string) => KIND_BY_SEGMENT[segment] ?? (() => { throw new ApiError(404, "not_found"); })();

export const GET = tenantRoute<{ kind: string }>("academics:read", "core.academics", async ({ url, ctx, svc, params }) =>
  json(await svc.academics.list(ctx.tenantId, kindOf(params.kind), filtersFrom(url, ["status", "wing_id", "class_id", "academic_session_id", "staff_id", "section_id"]), pageFrom(url))));

export const POST = tenantRoute<{ kind: string }>("academics:manage", "core.academics", async ({ req, ctx, svc, params }) =>
  json(await svc.academics.create({ tenantId: ctx.tenantId, userId: ctx.userId }, kindOf(params.kind), await readJson(req)), 201));
