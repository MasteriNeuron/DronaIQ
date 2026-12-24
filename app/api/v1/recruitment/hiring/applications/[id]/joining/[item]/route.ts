import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
const svc = () => createHiringService(createAdminClient() as unknown as HiringDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const PUT = tenantRoute<{ id: string; item: string }>("rec:joining_manage", "core.hr", async ({ req, ctx, params }) => json(await svc().updateJoiningItem(who(ctx), params.id, params.item, await readJson(req)), 200));
