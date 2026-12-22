import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, receptionFor } from "@/lib/modules/reception/http";

export const POST = tenantRoute("campus_ops:gate", "core.campus_ops", async ({ req, ctx }) => json(await receptionFor().visits.verifyPass(ctxOf(ctx), await readJson(req))));
