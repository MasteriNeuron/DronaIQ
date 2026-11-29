import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only, and never the person who raised it. Send { "decision": "reject", "note": "..." } to reject. */
export const POST = tenantRoute<{ id: string }>("procurement:po_approve", "core.procurement", async ({ req, ctx, svc, params }) => json(await svc.intel.indents.decide(ctx, idOr404(params.id), await readJson(req).catch(() => ({})))));
