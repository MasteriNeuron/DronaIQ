import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPushService } from "@/lib/modules/push/service";

export const POST = tenantRoute("push:subscribe", "core.campus_ops", async ({ req, ctx }) =>
  json(await createPushService(createAdminClient()).subscribe(ctx.tenantId, ctx.userId, await readJson(req)), 201));

export const DELETE = tenantRoute("push:subscribe", "core.campus_ops", async ({ req, ctx }) =>
  json(await createPushService(createAdminClient()).unsubscribe(ctx.tenantId, ctx.userId, await readJson(req))));
