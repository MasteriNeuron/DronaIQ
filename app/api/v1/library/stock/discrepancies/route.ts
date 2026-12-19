import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";

const actorOf = (ctx: { tenantId: string; userId: string; role: import("@/lib/auth/rbac").Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
const wf = () => createLibraryWorkflows(createAdminClient());

export const GET = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  return json({ items: await wf().listDiscrepancies(actorOf(ctx), new URL(req.url).searchParams.get("status") ?? undefined) });
});
