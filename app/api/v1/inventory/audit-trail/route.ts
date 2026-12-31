import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

/** Who did what and when across inventory, procurement and assets. Office roles only (the database checks the role again). */
export const GET = tenantRoute("campus_ops:write", "core.campus_ops", async ({ url, ctx }) =>
  json(await createInventoryProcurementService(createAdminClient()).auditTrail(ctx, Object.fromEntries(url.searchParams))));
