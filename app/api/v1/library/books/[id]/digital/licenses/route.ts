import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";

const actorOf = (ctx: { tenantId: string; userId: string; role: import("@/lib/auth/rbac").Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
const wf = () => createLibraryWorkflows(createAdminClient());

export const GET = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ ctx, params }) => {
  return json({ items: await wf().listLicenses(actorOf(ctx), params.id) });
});

export const POST = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  return json(await wf().saveLicense(actorOf(ctx), params.id, await readJson(req)), 201);
});
