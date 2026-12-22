import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor, queryOf } from "@/lib/modules/library/desk-http";

/** Look a copy up by barcode or accession number (the desk scanner). */
export const GET = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).lookupCopy(deskCtx(ctx), queryOf(req))));
