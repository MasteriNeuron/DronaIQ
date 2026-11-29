import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createInventoryService } from "@/lib/modules/inventory/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createInventoryService(createAdminClient());

  if (url.searchParams.get("format") === "csv") {
    const csv = await svc.exportItemsCsv(ctx.tenantId);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="inventory-stock.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  const activeParam = url.searchParams.get("is_active");
  const items = await svc.listItems(ctx.tenantId, {
    category: url.searchParams.get("category") ?? undefined,
    is_active: activeParam === "true" ? true : activeParam === "false" ? false : undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("campus_ops:write", "core.campus_ops", async ({ req, ctx }) => {
  const svc = createInventoryService(createAdminClient());
  const created = await svc.createItem(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
