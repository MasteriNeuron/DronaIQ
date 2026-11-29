import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { IMPORT_ENTITIES, type ImportEntity } from "@/lib/modules/bulk-import/service";
import { MAX_CSV_BYTES } from "@/lib/modules/bulk-import/csv";

const entityOf = (e: string): ImportEntity => (IMPORT_ENTITIES as readonly string[]).includes(e) ? (e as ImportEntity) : (() => { throw new ApiError(404, "not_found"); })();

/** Body: raw `text/csv`, or JSON `{ "csv": "...", "dry_run": true }`. `?dry_run=1` validates without writing. */
export const POST = tenantRoute<{ entity: string }>("bulk_import:run", "core.bulk_import", async ({ req, url, ctx, svc, params }) => {
  const entity = entityOf(params.entity);
  let csv: string, dryRun = url.searchParams.get("dry_run") === "1";
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const b = (await readJson(req)) as { csv?: unknown; dry_run?: unknown };
    if (typeof b?.csv !== "string") throw new ApiError(400, "invalid_request", "csv must be a string");
    csv = b.csv; dryRun = dryRun || b.dry_run === true;
  } else {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_CSV_BYTES) throw new ApiError(413, "payload_too_large");
    csv = await req.text();
  }
  return json(await svc.bulk.run({ tenantId: ctx.tenantId, userId: ctx.userId }, entity, csv, { dryRun }), dryRun ? 200 : 201);
});
