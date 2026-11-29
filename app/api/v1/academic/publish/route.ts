import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** The teacher decides what a family can see. Nothing is published by default. */
export const POST = tenantRoute("academic_intel:evidence_write", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.publish(ctx, await readJson(req))));
