import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("finance:anomaly_review", "core.financial_intelligence", async ({ url, ctx, svc }) => json(await svc.intel.anomalies.list(ctx, pickFilters(url, ["status", "severity"]), pageFrom(url))));
