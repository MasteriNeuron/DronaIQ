import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";
import { billingCreateSchema } from "@/lib/modules/extended-day/schemas";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ ctx }) => {
  try {
    return extResult(await extFor().listBilling(actorOf(ctx)));
  } catch (err) {
    return extError(err);
  }
});

export const POST = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const body = billingCreateSchema.parse(await readJson(req));
    return extResult(await extFor().createBilling(actorOf(ctx), body), 201);
  } catch (err) {
    return extError(err);
  }
});
