import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createChatbotService } from "@/lib/modules/chatbot/service";

export const GET = tenantRoute("chatbot:ask", "core.chatbot", async ({ ctx }) => {
  const svc = createChatbotService(createAdminClient());
  const items = await svc.listSessions({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    role: ctx.role,
  });
  return json({ items });
  
});
