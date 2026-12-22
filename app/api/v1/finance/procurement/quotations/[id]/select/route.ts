import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

export const POST = tenantRoute<{ id: string }>("procurement:indent_create", "core.procurement", async ({ req, ctx, svc, params }) => {
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  return json(await svc.intel.indents.selectQuotation(ctx, idOr404(params.id), body));
});
