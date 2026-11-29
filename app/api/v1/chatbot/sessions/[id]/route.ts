import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createChatbotService } from "@/lib/modules/chatbot/service";

export const GET = tenantRoute<{ id: string }>("chatbot:ask", "core.chatbot", async ({ ctx, params }) => {
  const { id } = params;
  const svc = createChatbotService(createAdminClient());
  return json(
    await svc.getSessionById(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
    ),
  );
  
});
