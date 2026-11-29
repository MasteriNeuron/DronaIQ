import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const POST = tenantRoute("procurement:grn_record", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.recordGrn(ctx, await readJson(req)), 201));
