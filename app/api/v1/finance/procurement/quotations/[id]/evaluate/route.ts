import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

export const POST = tenantRoute<{ id: string }>("procurement:indent_create", "core.procurement", async ({ req, ctx, svc, params }) => json(await svc.intel.indents.evaluateQuotation(ctx, idOr404(params.id), await readJson(req)), 201));
