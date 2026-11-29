import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Atomic batch roll-call. Teachers: assigned sections only, never a locked session. Principal / office: audited override. */
export const POST = tenantRoute("attendance:mark", "core.attendance", async ({ req, ctx, svc }) =>
  json(await svc.attendance.mark(ctx, await readJson(req))));
