import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";
import { programmeStatusSchema } from "@/lib/modules/extended-day/schemas";

export const POST = tenantRoute<{ id: string }>(EXT_PERM, EXT_PLUGIN, async ({ req, ctx, params }) => {
  try {
    const body = programmeStatusSchema.parse(await readJson(req));
    return extResult(await extFor().setProgrammeStatus(actorOf(ctx), params.id, body.status));
  } catch (err) {
    return extError(err);
  }
});
