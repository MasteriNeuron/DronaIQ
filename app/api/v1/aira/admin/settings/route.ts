import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import * as A from "@/lib/aira/admin";

const P = "chatbot:admin", PLUGIN = "aira_assistant";

export const GET = tenantRoute(P, PLUGIN, async ({ ctx }) => {
  const s = await A.getSettings(createAdminClient(), ctx);
  return json({ ...s, custom_avatar_data: undefined, has_custom_avatar: !!s.custom_avatar_data, custom_avatar: s.custom_avatar_data ? `data:${s.custom_avatar_mime};base64,${s.custom_avatar_data}` : null });
});
export const PUT = tenantRoute(P, PLUGIN, async ({ req, ctx }) => {
  const s = await A.saveSettings(createAdminClient(), ctx, await readJson(req));
  return json({ ...s, custom_avatar_data: undefined, has_custom_avatar: !!s.custom_avatar_data });
});
