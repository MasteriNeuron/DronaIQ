import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";
import { deskCtx, deskFor, queryOf } from "@/lib/modules/library/desk-http";

const actorOf = (ctx: { tenantId: string; userId: string; role: import("@/lib/auth/rbac").Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
const wf = (req: Request) => createLibraryWorkflows(createAdminClient(), { ipHash: extractAndHashClientIp(req) });

export const GET = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  return json(await deskFor(req).acquisitions.list(deskCtx(ctx), queryOf(req)));
});

export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  return json(await wf(req).requestAcquisition(actorOf(ctx), await readJson(req)), 201);
});
