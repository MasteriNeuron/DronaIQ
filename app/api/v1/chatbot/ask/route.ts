import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createChatbotService } from "@/lib/modules/chatbot/service";

export const POST = tenantRoute("chatbot:ask", "core.chatbot", async ({ req, ctx }) => {
  const svc = createChatbotService(createAdminClient());
  const result = await svc.askAuthenticated(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(result);
  
});
