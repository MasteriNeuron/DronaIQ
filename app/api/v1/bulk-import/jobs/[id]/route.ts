import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { uuid } from "@/lib/modules/common";

export const GET = tenantRoute<{ id: string }>("bulk_import:run", "core.bulk_import", async ({ ctx, svc, params }) => {
  if (!uuid.safeParse(params.id).success) throw new ApiError(404, "not_found");
  const job = await svc.bulk.getJob(ctx.tenantId, params.id);
  if (!job) throw new ApiError(404, "not_found");
  return json(job);
});
