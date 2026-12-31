import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";
import { enrolmentTransferSchema } from "@/lib/modules/extended-day/schemas";

export const POST = tenantRoute<{ id: string }>(EXT_PERM, EXT_PLUGIN, async ({ req, ctx, params }) => {
  try {
    const body = enrolmentTransferSchema.parse(await readJson(req));
    return extResult(await extFor().transferEnrolment(actorOf(ctx), params.id, body.target_programme_id, body.reason));
  } catch (err) {
    return extError(err);
  }
});
