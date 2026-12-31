import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
const svc = () => createHiringService(createAdminClient() as unknown as HiringDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ id: string }>("rec:talent_manage", "core.hr", async ({ req, ctx, params }) => json(await svc().addToPool(who(ctx), params.id, await readJson(req)), 200));

export const DELETE = tenantRoute<{ id: string }>("rec:talent_manage", "core.hr", async ({ req, ctx, params }) => json(await svc().removeFromPool(who(ctx), params.id, await readJson(req)), 200));
