import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult } from "@/lib/modules/extended-day/http";
import { attendanceCorrectSchema } from "@/lib/modules/extended-day/schemas";

export const POST = tenantRoute<{ id: string }>(EXT_PERM, EXT_PLUGIN, async ({ req, ctx, params }) => {
  try {
    const body = attendanceCorrectSchema.parse(await readJson(req));
    return extResult(await extFor().correctAttendance(actorOf(ctx), params.id, body.status, body.reason));
  } catch (err) {
    return extError(err);
  }
});
