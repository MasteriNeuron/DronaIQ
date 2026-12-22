import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

/** Unlinks a document reference. The link stays on record (removed_at, removed_by) for the audit trail. */
export const DELETE = tenantRoute<{ id: string }>(["procurement:indent_create", "procurement:invoice_match", "procurement:grn_record"], "core.procurement", async ({ ctx, params }) =>
  json(await createInventoryProcurementService(createAdminClient()).documents.remove(ctx, params.id)));
