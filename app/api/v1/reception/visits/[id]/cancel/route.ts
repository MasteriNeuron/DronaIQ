import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, receptionFor } from "@/lib/modules/reception/http";

export const POST = tenantRoute<{ id: string }>("campus_ops:self_service", "core.campus_ops", async ({ req, ctx, params }) => json(await receptionFor().visits.cancel(ctxOf(ctx), params.id, await readJson(req))));
