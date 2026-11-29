import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** Nursery to Class 12, sections A/B and standard CBSE subjects. Idempotent. */
export const POST = tenantRoute("academics:manage", "core.academics", async ({ req, ctx, svc }) => {
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  return json(await svc.academics.seedDefaultIndianK12Structure({ tenantId: ctx.tenantId, userId: ctx.userId }, body));
});
