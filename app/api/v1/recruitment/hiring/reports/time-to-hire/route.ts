import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
const svc = () => createHiringService(createAdminClient() as unknown as HiringDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute("rec:reports_read", "core.hr", async ({ req, ctx }) => json(await svc().timeToHire(who(ctx), { from: new URL(req.url).searchParams.get("from") ?? undefined, to: new URL(req.url).searchParams.get("to") ?? undefined }), 200));
