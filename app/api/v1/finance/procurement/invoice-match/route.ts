import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Runs the 3-way match. A clean match posts the payable; a failure waits for a principal's written override. */
export const POST = tenantRoute("procurement:invoice_match", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.invoices.match(ctx, await readJson(req))));
