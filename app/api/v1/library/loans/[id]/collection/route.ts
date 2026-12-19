import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";

const actorOf = (ctx: { tenantId: string; userId: string; role: import("@/lib/auth/rbac").Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
const wf = () => createLibraryWorkflows(createAdminClient());

export const POST = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  return json(await wf().requestCollection(actorOf(ctx), params.id, req.headers.get("idempotency-key") ?? undefined), 201);
});
