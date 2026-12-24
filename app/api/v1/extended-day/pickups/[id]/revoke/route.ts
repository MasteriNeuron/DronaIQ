import { tenantRoute } from "@/lib/api/v1";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";

export const POST = tenantRoute<{ id: string }>(EXT_PERM, EXT_PLUGIN, async ({ ctx, params }) => {
  try {
    return extResult(await extFor().revokePickupAuthorisation(actorOf(ctx), params.id));
  } catch (err) {
    return extError(err);
  }
});
