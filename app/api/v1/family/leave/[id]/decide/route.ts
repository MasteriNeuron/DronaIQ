import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, familyFor } from "@/lib/modules/family/http";

export const POST = tenantRoute<{ id: string }>("attendance:mark", "core.portals", async ({ req, ctx, params }) => json(await familyFor().leave.decide(ctxOf(ctx), params.id, await readJson(req))));
