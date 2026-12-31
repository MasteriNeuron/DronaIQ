import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only, and never the person who asked (both enforced by the database). */
export const POST = tenantRoute<{ id: string }>("procurement:po_approve", "core.procurement", async ({ req, ctx, svc, params }) => json(await svc.intel.procurementControls.decideException(ctx, idOr404(params.id), await readJson(req))));
