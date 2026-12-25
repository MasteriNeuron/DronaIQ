import { principalFor, tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createWorkflowService } from "@/lib/modules/workflows/service";

/**
 * Approval requests. GET ?view=inbox (what I may decide) or ?view=mine (what I raised). POST raises one; who may raise
 * which kind, and who may decide it, is decided by lib/authz with the caller's roles, grants and scopes.
 */
export const GET = tenantRoute("workflows:request", "core.rbac", async ({ url, ctx }) => {
  const p = await principalFor(ctx);
  const wf = createWorkflowService(createAdminClient());
  const view = url.searchParams.get("view") === "inbox" ? "inbox" : "mine";
  return json({ view, items: view === "inbox" ? await wf.inbox(p) : await wf.mine(p) });
});

export const POST = tenantRoute("workflows:request", "core.rbac", async ({ req, ctx }) => {
  const body = (await req.json().catch(() => null)) as { kind?: unknown; input?: unknown } | null;
  if (!body) throw new ApiError(400, "invalid_request");
  const p = await principalFor(ctx);
  const item = await createWorkflowService(createAdminClient()).raise(p, body.kind, body.input);
  return json({ item }, 201);
});
