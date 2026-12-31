import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

const actorOf = (ctx: { tenantId: string; userId: string; role: import("@/lib/auth/rbac").Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
const wf = (req: Request) => createLibraryWorkflows(createAdminClient(), { ipHash: extractAndHashClientIp(req) });

export const GET = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  // The desk read model: each copy with its open loan, limited to the campuses this person works at.
  return json({ items: await deskFor(req).copies(deskCtx(ctx), params.id) });
});

export const POST = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  return json(await wf(req).addCopy(actorOf(ctx), params.id, await readJson(req)), 201);
});
