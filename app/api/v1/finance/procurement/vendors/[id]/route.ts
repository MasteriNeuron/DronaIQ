import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Vendor performance scorecard: on-time delivery, acceptance, invoice discrepancy rate and price trend. */
export const GET = tenantRoute<{ id: string }>(["procurement:indent_create", "procurement:invoice_match"], "core.procurement", async ({ ctx, svc, params }) => json(await svc.intel.vendors.scorecard(ctx, idOr404(params.id))));

/** The desk can fix contact details; approving or suspending a vendor needs finance, and the database checks that again. */
export const PATCH = tenantRoute<{ id: string }>("procurement:indent_create", "core.procurement", async ({ req, ctx, svc, params }) => json(await svc.intel.vendors.update(ctx, idOr404(params.id), await readJson(req))));
