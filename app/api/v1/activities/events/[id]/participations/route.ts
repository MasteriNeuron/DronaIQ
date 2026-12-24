import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";

export const GET = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ url, ctx, params }) => {
  const { id } = params;
  const svc = createActivitiesService(createAdminClient());
  return json(await svc.listEventParticipations(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    pageFrom(url),
  ));
});

export const POST = tenantRoute<{ id: string }>(["campus_life:register", "campus_life:record"], "core.campus_life", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createActivitiesService(createAdminClient());
  const body = await readJson(req);
  const key = req.headers.get("idempotency-key");
  const input = key && body !== null && typeof body === "object" && !Array.isArray(body)
    ? { ...(body as Record<string, unknown>), idempotency_key: key }
    : body;
  const created = await svc.recordEventParticipation(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    input,
  );
  return json(created, 201);
});
