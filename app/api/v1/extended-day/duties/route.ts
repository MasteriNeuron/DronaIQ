import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";
import { dutyAssignSchema } from "@/lib/modules/extended-day/schemas";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ ctx }) => {
  try {
    return extResult(await extFor().listDuties(actorOf(ctx)));
  } catch (err) {
    return extError(err);
  }
});

export const POST = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const body = dutyAssignSchema.parse(await readJson(req));
    return extResult(await extFor().assignDuty(actorOf(ctx), body), 201);
  } catch (err) {
    return extError(err);
  }
});
