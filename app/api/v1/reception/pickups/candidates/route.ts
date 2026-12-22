import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, queryOf, receptionFor } from "@/lib/modules/reception/http";

export const GET = tenantRoute("campus_ops:gate", "core.campus_ops", async ({ req, ctx }) => json(await receptionFor().pickups.candidates(ctxOf(ctx), queryOf(req))));
