import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
const svc = () => createFamilyService(createAdminClient() as unknown as FamilyDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute("fam:link_manage", "core.sis", async ({ req, ctx }) => json(await svc().openCase(who(ctx), await readJson(req)), 201));

export const GET = tenantRoute("fam:case_manage", "core.sis", async ({ req, ctx }) => json(await svc().listCases(who(ctx), new URL(req.url).searchParams.get("status") ?? undefined), 200));
