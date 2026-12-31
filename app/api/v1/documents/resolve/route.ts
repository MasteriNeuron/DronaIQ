import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService, auditOf } from "@/lib/modules/documents/server";

const body = z.object({ ref: z.string().min(1).max(500) });

/** Module 17 contract: resolves a stored `m25:doc:<id>` reference to metadata for a caller who may see it. Unknown, unsupported and forbidden are all `resolved:false`. */
export const POST = tenantRoute("documents:read", "core.certificates", async ({ req, ctx }) => {
  const b = body.parse(await readJson(req));
  return json(await documentsService().resolveRef({ tenantId: ctx.tenantId, userId: ctx.userId }, b.ref, auditOf(req)));
});
