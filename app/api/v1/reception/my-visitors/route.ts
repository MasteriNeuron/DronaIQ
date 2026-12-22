import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, receptionFor } from "@/lib/modules/reception/http";

export const GET = tenantRoute("campus_ops:self_service", "core.campus_ops", async ({ ctx }) => json(await receptionFor().visits.mine(ctxOf(ctx))));
