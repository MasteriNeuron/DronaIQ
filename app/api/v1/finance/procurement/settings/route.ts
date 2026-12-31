import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("procurement:indent_create", "core.procurement", async ({ ctx, svc }) => json(await svc.intel.procurementControls.getSettings(ctx)));

/** Principal only (checked by the database): the minimum number of quotations a purchase needs. */
export const PUT = tenantRoute("procurement:po_approve", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.procurementControls.setMinQuotations(ctx, await readJson(req))));
