import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamRegistrationService } from "@/lib/modules/exams/registration";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamRegistrationService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ ruleId: string }>("exams:eligibility_verify", "core.exams", async ({ req, ctx, params }) => json(await svc().enforceRule(who(ctx), params.ruleId, await readJson(req)), 200));
