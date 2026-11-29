import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json, pageFrom, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("admissions:manage", "core.admissions_enroll", async ({ url, ctx, svc }) =>
  json(await svc.admissions.list(ctx.tenantId, filtersFrom(url, ["academic_session_id", "target_class_id", "status", "q"]), pageFrom(url))));

export const POST = tenantRoute("admissions:manage", "core.admissions_enroll", async ({ req, ctx, svc }) =>
  json(await svc.admissions.create({ tenantId: ctx.tenantId, userId: ctx.userId }, await readJson(req)), 201));
