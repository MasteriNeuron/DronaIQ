import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult, queryOf } from "@/lib/modules/extended-day/http";
import { pickupAuthSaveSchema } from "@/lib/modules/extended-day/schemas";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    return extResult(await extFor().listPickupAuthorisations(actorOf(ctx), queryOf(req)));
  } catch (err) {
    return extError(err);
  }
});

export const POST = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const body = pickupAuthSaveSchema.parse(await readJson(req));
    return extResult(await extFor().savePickupAuthorisation(actorOf(ctx), body), 201);
  } catch (err) {
    return extError(err);
  }
});
