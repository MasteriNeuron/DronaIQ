import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { documentsService, auditOf } from "@/lib/modules/documents/server";

/** GET ?purpose=preview|download&version=N&ttl_seconds=300..900. Authorised on the server, logged, and answered with a short-lived signed URL only. */
export const GET = tenantRoute<{ id: string }>("documents:read", "core.certificates", async ({ req, url, ctx, params }) => {
  const purpose = url.searchParams.get("purpose") === "preview" ? "preview" : "download";
  const v = Number(url.searchParams.get("version"));
  const ttl = Number(url.searchParams.get("ttl_seconds"));
  return json(await documentsService().fileUrl({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, {
    purpose, version: Number.isInteger(v) && v > 0 ? v : null, ttlSeconds: Number.isFinite(ttl) && ttl > 0 ? ttl : undefined, ...auditOf(req),
  }));
});
