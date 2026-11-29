import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("staff_attendance:manage", "core.attendance", async ({ url, ctx, svc }) =>
  json(await svc.attendance.staffList(ctx.tenantId, filtersFrom(url, ["date", "month", "staff_id"]))));

export const POST = tenantRoute("staff_attendance:manage", "core.attendance", async ({ req, ctx, svc }) =>
  json(await svc.attendance.staffMark(ctx, await readJson(req))));
