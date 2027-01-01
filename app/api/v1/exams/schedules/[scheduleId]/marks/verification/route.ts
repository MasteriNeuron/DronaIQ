import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamLedgerService(createAdminClient() as unknown as LedgerDb);

/** The review queue: every mark with its status, rejection reason and whether the caller may decide it. */
export const GET = tenantRoute<{ scheduleId: string }>("exams:marks_read", "core.exams", async ({ ctx, params }) =>
  json(await svc().reviewMarks({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role, designation: ctx.designation }, params.scheduleId), 200));

/** Verify or reject marks. Principal or exam controller only, and never marks the caller entered or changed (the database enforces that). */
export const POST = tenantRoute<{ scheduleId: string }>("exams:marks_verify", "core.exams", async ({ req, ctx, params }) =>
  json(await svc().verifyMarks({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role, designation: ctx.designation }, params.scheduleId, await readJson(req)), 200));
