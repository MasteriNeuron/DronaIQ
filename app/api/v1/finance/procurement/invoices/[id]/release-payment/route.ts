import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only. */
export const POST = tenantRoute<{ id: string }>("procurement:payment_release", "core.procurement", async ({ req, ctx, svc, params }) => json(await svc.intel.invoices.releasePayment(ctx, idOr404(params.id), await readJson(req))));
