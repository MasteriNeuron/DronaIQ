import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult, queryOf } from "@/lib/modules/extended-day/http";
import { attendanceMarkSchema } from "@/lib/modules/extended-day/schemas";

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    return extResult(await extFor().listAttendance(actorOf(ctx), queryOf(req)));
  } catch (err) {
    return extError(err);
  }
});

export const POST = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const body = attendanceMarkSchema.parse(await readJson(req));
    return extResult(await extFor().markAttendance(actorOf(ctx), body));
  } catch (err) {
    return extError(err);
  }
});
