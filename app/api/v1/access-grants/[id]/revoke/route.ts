import { z } from "zod";
import { principalFor, tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createWorkflowService } from "@/lib/modules/workflows/service";

/** End a temporary access early: whoever can grant access in the school, or the person who holds it. */
export const POST = tenantRoute<{ id: string }>("workflows:request", "core.rbac", async ({ req, ctx, params }) => {
  if (!z.uuid().safeParse(params.id).success) throw new ApiError(400, "invalid_request");
  const b = (await req.json().catch(() => ({}))) as { reason?: unknown };
  const p = await principalFor(ctx);
  return json({ item: await createWorkflowService(createAdminClient()).revokeGrant(p, params.id, typeof b.reason === "string" ? b.reason : "") });
});
