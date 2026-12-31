import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, queryOf, receptionFor } from "@/lib/modules/reception/http";

export const GET = tenantRoute("campus_ops:gate", "core.campus_ops", async ({ req, ctx }) => json(await receptionFor().pickups.list(ctxOf(ctx), queryOf(req))));
export const POST = tenantRoute("campus_ops:gate", "core.campus_ops", async ({ req, ctx }) => json(await receptionFor().pickups.request(ctxOf(ctx), await readJson(req)), 201));
