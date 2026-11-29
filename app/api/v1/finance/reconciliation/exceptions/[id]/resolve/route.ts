import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** A person decides. A resolution note is mandatory and the decision is written to the audit log. */
export const POST = tenantRoute<{ id: string }>("finance:reconcile", "core.reconciliation", async ({ req, ctx, svc, params }) =>
  json(await svc.finance.reconciliation.resolve(ctx, idOr404(params.id), await readJson(req))));
