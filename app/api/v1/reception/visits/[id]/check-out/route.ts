import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, receptionFor } from "@/lib/modules/reception/http";

export const POST = tenantRoute<{ id: string }>("campus_ops:gate", "core.campus_ops", async ({ ctx, params }) => json(await receptionFor().visits.checkOut(ctxOf(ctx), params.id)));
