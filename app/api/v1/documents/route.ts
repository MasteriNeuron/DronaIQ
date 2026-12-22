import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { createDocumentSchema } from "@/lib/modules/documents/schemas";

const FILTERS = ["q", "category", "subject_kind", "subject_id", "entity_type", "entity_id", "campus_code", "status", "expiring_within_days", "mine"] as const;

export const GET = tenantRoute("documents:read", "core.certificates", async ({ url, ctx }) => {
  const filters: Record<string, unknown> = { ...pageFrom(url) };
  for (const k of FILTERS) { const v = url.searchParams.get(k); if (v) filters[k] = k === "mine" ? v === "true" : v; }
  return json(await documentsService().listDocuments({ tenantId: ctx.tenantId, userId: ctx.userId }, filters));
});

export const POST = tenantRoute("documents:write", "core.certificates", async ({ req, ctx }) => {
  const body = createDocumentSchema.parse(await readJson(req));
  return json(await documentsService().createDocument({ tenantId: ctx.tenantId, userId: ctx.userId }, body), 201);
});
