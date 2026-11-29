import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json, pageFrom, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("staff:read", "core.rbac", async ({ url, ctx, svc }) =>
  json(await svc.staff.list(ctx.tenantId, filtersFrom(url, ["q", "status", "staff_category"]), pageFrom(url))));

export const POST = tenantRoute("staff:manage", "core.rbac", async ({ req, ctx, svc }) =>
  json(await svc.staff.create({ tenantId: ctx.tenantId, userId: ctx.userId }, await readJson(req)), 201));
