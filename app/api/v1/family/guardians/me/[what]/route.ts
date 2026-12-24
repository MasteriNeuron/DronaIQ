import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
const svc = () => createFamilyService(createAdminClient() as unknown as FamilyDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ what: string }>("fam:own", "core.sis", async ({ req, ctx, params }) => json(await svc().myItems(who(ctx), params.what, new URL(req.url).searchParams.get("student_id") ?? undefined), 200));
