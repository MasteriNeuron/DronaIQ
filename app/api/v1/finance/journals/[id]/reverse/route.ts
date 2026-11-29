import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only. Posts a mirrored entry; the original is never edited. */
export const POST = tenantRoute<{ id: string }>("finance:journal_reverse", "core.accounting", async ({ req, ctx, svc, params }) =>
  json(await svc.finance.journals.reverse(ctx, idOr404(params.id), await readJson(req)), 201));
