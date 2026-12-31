import { tenantRoute } from "@/lib/api/v1";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult, queryOf } from "@/lib/modules/extended-day/http";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const q = queryOf(req);
    const limit = Math.min(200, Math.max(1, Number(q.limit ?? 50) || 50));
    return extResult(await extFor().listAudit(actorOf(ctx), limit));
  } catch (err) {
    return extError(err);
  }
});
