import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createWelfareService } from "@/lib/modules/welfare/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createWelfareService(createAdminClient());
  const items = await svc.listDisciplineRecords(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    {
      student_id: url.searchParams.get("student_id") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    },
  );
  return json({ items });
  
});

export const POST = tenantRoute("campus_life:record", "core.campus_life", async ({ req, ctx }) => {
  const svc = createWelfareService(createAdminClient());
  const created = await svc.createDisciplineRecord(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
