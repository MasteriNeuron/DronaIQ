import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
const svc = () => createFamilyService(createAdminClient() as unknown as FamilyDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ id: string }>("fam:read", "core.sis", async ({ req, ctx, params }) => json(await svc().checkConsent(who(ctx), params.id, new URL(req.url).searchParams.get("purpose") ?? "", new URL(req.url).searchParams.get("scope_ref") ?? undefined), 200));
