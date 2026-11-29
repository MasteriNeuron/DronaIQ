import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const POST = tenantRoute("academic_intel:evidence_write", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.recordObservation(ctx, await readJson(req)), 201));
