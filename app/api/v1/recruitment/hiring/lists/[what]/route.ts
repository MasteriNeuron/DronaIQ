import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
const svc = () => createHiringService(createAdminClient() as unknown as HiringDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ what: string }>("rec:read", "core.hr", async ({ req, ctx, params }) => json(await svc().list(who(ctx), params.what, Object.fromEntries(new URL(req.url).searchParams)), 200));
