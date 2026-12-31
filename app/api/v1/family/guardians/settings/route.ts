import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
const svc = () => createFamilyService(createAdminClient() as unknown as FamilyDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute("fam:read", "core.sis", async ({ ctx }) => json(await svc().getSettings(who(ctx)), 200));

export const PUT = tenantRoute("fam:settings_manage", "core.sis", async ({ req, ctx }) => json(await svc().setSettings(who(ctx), await readJson(req)), 200));
