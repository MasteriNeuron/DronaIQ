import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

/** Queue today's overdue, due-soon and licence-ending notices through Module 18 (delivery is Module 18's worker; nothing is sent from here). */
export const POST = tenantRoute("campus_life:approve", "core.campus_life", async ({ req, ctx }) => {
  const body = await readJson(req).catch(() => ({})) as { today?: string };
  return json(await deskFor(req).notifications.run(deskCtx(ctx), body));
});
