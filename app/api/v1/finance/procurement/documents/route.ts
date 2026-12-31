import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createInventoryProcurementService } from "@/lib/modules/inventory-procurement/service";

const PERMS = ["procurement:indent_create", "procurement:invoice_match", "procurement:grn_record"] as const;

/** Document references linked to one record: `?entity_type=purchase_order&entity_id=<uuid>`. References only; no file is stored or fetched here. */
export const GET = tenantRoute(PERMS, "core.procurement", async ({ url, ctx }) =>
  json(await createInventoryProcurementService(createAdminClient()).documents.list(ctx, Object.fromEntries(url.searchParams))));

export const POST = tenantRoute(PERMS, "core.procurement", async ({ req, ctx }) =>
  json(await createInventoryProcurementService(createAdminClient()).documents.add(ctx, await readJson(req)), 201));
