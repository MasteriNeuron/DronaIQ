import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

/** Counts of what is waiting on someone (indents, purchase orders, invoices, exceptions, adjustments, assets to register). */
export const GET = tenantRoute(["procurement:indent_create", "procurement:po_approve", "procurement:invoice_match", "procurement:grn_record"], "core.procurement", async ({ ctx }) =>
  json(await createInventoryProcurementService(createAdminClient()).summary(ctx)));
