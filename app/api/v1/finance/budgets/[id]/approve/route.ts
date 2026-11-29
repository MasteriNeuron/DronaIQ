import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only. */
export const POST = tenantRoute<{ id: string }>("finance:budget_approve", "core.budgets", async ({ ctx, svc, params }) => json(await svc.intel.budgets.approve(ctx, idOr404(params.id))));
