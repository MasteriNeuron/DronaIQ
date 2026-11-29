import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only. Every revision is recorded with its reason. */
export const POST = tenantRoute<{ id: string }>("finance:budget_approve", "core.budgets", async ({ req, ctx, svc, params }) => json(await svc.intel.budgets.revise(ctx, idOr404(params.id), await readJson(req))));
