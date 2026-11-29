import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Records one piece of evidence, then recalculates the snapshot and the gaps in the same transaction. */
export const POST = tenantRoute("academic_intel:evidence_write", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.recordEvidence(ctx, await readJson(req)), 201));
