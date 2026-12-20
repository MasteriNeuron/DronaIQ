import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute<{ id: string }>("procurement:indent_create", "core.procurement", async ({ ctx, svc, params }) => json(await svc.intel.indents.compareQuotations(ctx, idOr404(params.id))));
