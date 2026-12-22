import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

/** Accepted goods-receipt lines that still have units without an asset record. */
export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ ctx }) =>
  json(await createInventoryProcurementService(createAdminClient()).capitalizableLines(ctx)));
