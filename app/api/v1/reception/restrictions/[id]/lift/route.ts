import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, receptionFor } from "@/lib/modules/reception/http";

export const POST = tenantRoute<{ id: string }>("campus_ops:gate", "core.campus_ops", async ({ req, ctx, params }) => json(await receptionFor().restrictions.lift(ctxOf(ctx), params.id, await readJson(req).catch(() => ({})))));
