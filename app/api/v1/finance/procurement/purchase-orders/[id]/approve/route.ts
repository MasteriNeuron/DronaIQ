import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only. Checks the vendor and the budget, then commits the money; a shortfall needs a written override reason. */
export const POST = tenantRoute<{ id: string }>("procurement:po_approve", "core.procurement", async ({ req, ctx, svc, params }) => json(await svc.intel.purchaseOrders.approve(ctx, idOr404(params.id), await readJson(req).catch(() => ({})))));
