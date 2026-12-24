import { tenantRoute } from "@/lib/api/v1";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ ctx }) => {
  try {
    return extResult(await extFor().familyOverview(actorOf(ctx)));
  } catch (err) {
    return extError(err);
  }
});
