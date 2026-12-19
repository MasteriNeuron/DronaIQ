import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";

const actorOf = (ctx: { tenantId: string; userId: string; role: import("@/lib/auth/rbac").Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
const wf = () => createLibraryWorkflows(createAdminClient());

export const PUT = tenantRoute<{ key: string }>("campus_life:approve", "core.campus_life", async ({ req, ctx, params }) => {
  return json(await wf().setAdapter(actorOf(ctx), params.key, await readJson(req)));
});
