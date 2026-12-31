import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamSeatingService } from "@/lib/modules/exams/seating";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamSeatingService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ sessionId: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) => json(await svc().assignRoom(who(ctx), params.sessionId, await readJson(req)), 200));
export const DELETE = tenantRoute<{ sessionId: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) => json(await svc().removeRoom(who(ctx), params.sessionId, await readJson(req)), 200));
