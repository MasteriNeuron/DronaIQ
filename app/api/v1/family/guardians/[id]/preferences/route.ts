import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
const svc = () => createFamilyService(createAdminClient() as unknown as FamilyDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ id: string }>("fam:comm_prefs", "core.sis", async ({ ctx, params }) => json(await svc().getPrefs(who(ctx), params.id), 200));

export const PUT = tenantRoute<{ id: string }>("fam:comm_prefs", "core.sis", async ({ req, ctx, params }) => json(await svc().setPrefs(who(ctx), params.id, await readJson(req)), 200));
