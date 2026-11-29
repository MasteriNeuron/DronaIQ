import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom } from "@/lib/api/errors";

export const GET = tenantRoute("bulk_import:run", "core.bulk_import", async ({ url, ctx, svc }) => json(await svc.bulk.listJobs(ctx.tenantId, pageFrom(url))));
