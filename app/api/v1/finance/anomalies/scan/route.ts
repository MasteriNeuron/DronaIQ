import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Checks recent refunds, accepted settlement differences and out-of-hours postings. Flags are review prompts, not accusations. */
export const POST = tenantRoute("finance:anomaly_review", "core.financial_intelligence", async ({ req, ctx, svc }) => json(await svc.intel.anomalies.scan(ctx, await readJson(req).catch(() => ({})))));
