import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import * as A from "@/lib/aira/admin";

const P = "chatbot:admin", PLUGIN = "aira_assistant";

/** Raw image bytes in the body (at most 10 KB); validated and, for SVG, rebuilt before saving. */
export const POST = tenantRoute(P, PLUGIN, async ({ req, ctx }) => {
  if (Number(req.headers.get("content-length") ?? 0) > 10 * 1024) throw new ApiError(400, "validation_error", "The file is over 10 KB.");
  const bytes = new Uint8Array(await req.arrayBuffer());
  return json(await A.uploadAvatar(createAdminClient(), ctx, bytes), 201);
});
export const DELETE = tenantRoute(P, PLUGIN, async ({ ctx }) => {
  await A.resetAvatar(createAdminClient(), ctx);
  return json({ ok: true });
});
