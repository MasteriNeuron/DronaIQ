import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { attachmentIssueSchema } from "@/lib/modules/documents/schemas";

/**
 * Module 18 contract (sender): returns an opaque token, shown once, that a message may carry. The recipient opens it at
 * POST /api/v1/documents/attachments/open, where their own access is checked again. The token expires, is bound to one recipient and has a use limit.
 */
export const POST = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ req, ctx, params }) => {
  const b = attachmentIssueSchema.parse(await readJson(req));
  return json(await documentsService().issueAttachment({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, b), 201);
});

/** Withdraws every open attachment link for this document. */
export const DELETE = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ ctx, params }) =>
  json(await documentsService().revokeAttachments({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id)));
