import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createChatbotService } from "@/lib/modules/chatbot/service";
import { assertPluginEnabled } from "@/lib/plugins/registry";

/** Roles whose chat is the Parent AI add-on; staff use the school AI that comes with the ERP. */
const PARENT_AI_ROLES: readonly string[] = ["parent", "student"];

export const POST = tenantRoute("chatbot:ask", "core.chatbot", async ({ req, ctx }) => {
  if (PARENT_AI_ROLES.includes(ctx.role)) await assertPluginEnabled(ctx.tenantId, "parent_ai");
  const svc = createChatbotService(createAdminClient());
  const result = await svc.askAuthenticated(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(result);
});
