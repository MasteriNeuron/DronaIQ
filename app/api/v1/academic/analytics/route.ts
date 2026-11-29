import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("academic_intel:read", "core.academic_intelligence", async ({ url, ctx, svc }) => json(await svc.academic.analytics(ctx, pickFilters(url, ["academic_session_id", "section_id", "subject_id"]))));
