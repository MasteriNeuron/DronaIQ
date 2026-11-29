import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const GET = tenantRoute<{ sectionId: string }>("attendance:read", "core.attendance", async ({ url, ctx, svc, params }) => {
  if (!uuid.safeParse(params.sectionId).success) throw new ApiError(404, "not_found");
  return json(await svc.attendance.sectionDaily(ctx, params.sectionId, filtersFrom(url, ["date"]), url.searchParams.get("academic_session_id") ?? undefined));
});
