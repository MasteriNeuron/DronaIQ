import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** A person decides; a note is mandatory for a final resolution. */
export const POST = tenantRoute<{ id: string }>("finance:anomaly_review", "core.financial_intelligence", async ({ req, ctx, svc, params }) => json(await svc.intel.anomalies.resolve(ctx, idOr404(params.id), await readJson(req))));
