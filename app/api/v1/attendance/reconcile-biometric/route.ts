import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const POST = tenantRoute("biometric:manage", "core.attendance", async ({ req, ctx, svc }) => {
  const body = req.headers.get("content-length") === "0" || !req.headers.get("content-length") ? {} : await readJson(req);
  return json(await svc.attendance.reconcileBiometricPunches(ctx, body));
});
