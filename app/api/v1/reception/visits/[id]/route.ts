import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, receptionFor } from "@/lib/modules/reception/http";

export const GET = tenantRoute<{ id: string }>("campus_ops:self_service", "core.campus_ops", async ({ ctx, params }) => json(await receptionFor().visits.get(ctxOf(ctx), params.id)));
