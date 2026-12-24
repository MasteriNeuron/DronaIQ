import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
const svc = () => createHiringService(createAdminClient() as unknown as HiringDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute("rec:read", "core.hr", async ({ ctx }) => json(await svc().getSettings(who(ctx)), 200));

export const PUT = tenantRoute("rec:plan_approve", "core.hr", async ({ req, ctx }) => json(await svc().setSettings(who(ctx), await readJson(req)), 200));
