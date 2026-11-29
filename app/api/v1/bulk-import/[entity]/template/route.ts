import { tenantRoute } from "@/lib/api/v1";
import { ApiError } from "@/lib/api/errors";
import { IMPORT_ENTITIES, type ImportEntity } from "@/lib/modules/bulk-import/service";

export const GET = tenantRoute<{ entity: string }>("bulk_import:run", "core.bulk_import", async ({ svc, params }) => {
  if (!(IMPORT_ENTITIES as readonly string[]).includes(params.entity)) throw new ApiError(404, "not_found");
  const headers = svc.bulk.templateHeaders(params.entity as ImportEntity);
  return new Response(`${headers.join(",")}\r\n`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${params.entity}-template.csv"`, "Cache-Control": "no-store" } });
});
