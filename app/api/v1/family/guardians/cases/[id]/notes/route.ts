import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
const svc = () => createFamilyService(createAdminClient() as unknown as FamilyDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ id: string }>("fam:case_manage", "core.sis", async ({ req, ctx, params }) => json(await svc().listCaseNotes(who(ctx), params.id, Object.fromEntries(new URL(req.url).searchParams)), 200));

export const POST = tenantRoute<{ id: string }>("fam:case_manage", "core.sis", async ({ req, ctx, params }) => json(await svc().addCaseNote(who(ctx), params.id, await readJson(req)), 200));
