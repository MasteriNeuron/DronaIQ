import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute<{ id: string }>("academic_intel:read", "core.academic_intelligence", async ({ ctx, svc, params }) => json(await svc.academic.grading.get(ctx, idOr404(params.id))));
