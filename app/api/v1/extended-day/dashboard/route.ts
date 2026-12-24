import { tenantRoute } from "@/lib/api/v1";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult, queryOf } from "@/lib/modules/extended-day/http";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const q = queryOf(req);
    return extResult(await extFor().dashboard(actorOf(ctx), q.campus_id ?? null));
  } catch (err) {
    return extError(err);
  }
});
