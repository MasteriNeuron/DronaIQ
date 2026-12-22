import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { DOC_CATEGORIES } from "@/lib/modules/documents/schemas";

const q = z.object({ subject_kind: z.enum(["student", "staff"]), category: z.enum(DOC_CATEGORIES), limit: z.coerce.number().int().min(1).max(500).default(100) });

export const GET = tenantRoute("documents:admin", "core.certificates", async ({ url, ctx }) => {
  const f = q.parse(Object.fromEntries(url.searchParams));
  return json(await documentsService().missing({ tenantId: ctx.tenantId, userId: ctx.userId }, f.subject_kind, f.category, f.limit));
});
