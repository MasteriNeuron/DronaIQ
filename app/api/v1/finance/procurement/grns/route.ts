import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

/** Goods receipt history with accepted and rejected quantities per line. `po_id`, `limit` (max 200) and `offset` are optional. */
export const GET = tenantRoute(["procurement:grn_record", "procurement:indent_create", "procurement:invoice_match"], "core.procurement", async ({ url, ctx }) =>
  json(await createInventoryProcurementService(createAdminClient()).grns(ctx, Object.fromEntries(url.searchParams))));
