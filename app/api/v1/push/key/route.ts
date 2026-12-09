import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { vapidFromEnv } from "@/lib/modules/push/send";

/** The public half of the push key, so the browser can subscribe. 404 when the school's host has push switched off. */
export const GET = tenantRoute("push:subscribe", "core.campus_ops", async () => {
  const v = vapidFromEnv();
  return v ? json({ publicKey: v.publicKey }) : json({ error: "not_found" }, 404);
});
