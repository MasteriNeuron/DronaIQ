import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
const svc = () => createHiringService(createAdminClient() as unknown as HiringDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute("rec:candidate_manage", "core.hr", async ({ req, ctx }) => json(await svc().submitApplication(who(ctx), await readJson(req)), 201));

export const GET = tenantRoute("rec:read", "core.hr", async ({ req, ctx }) => json(await svc().listApplications(who(ctx), Object.fromEntries(new URL(req.url).searchParams)), 200));
