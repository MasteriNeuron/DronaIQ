import { invalidateSchool } from "@/lib/aira/server";
import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createChatbotService } from "@/lib/modules/chatbot/service";

export const PATCH = tenantRoute<{ id: string }>("chatbot:admin", "core.chatbot", async ({ req, ctx, params }) => {
  invalidateSchool(ctx.tenantId);
  const { id } = params;
  const svc = createChatbotService(createAdminClient());
  return json(
    await svc.updateKnowledgeDoc(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      await readJson(req),
      extractAndHashClientIp(req),
    ),
  );
  
});

export const DELETE = tenantRoute<{ id: string }>("chatbot:admin", "core.chatbot", async ({ req, ctx, params }) => {
  invalidateSchool(ctx.tenantId);
  const { id } = params;
  const svc = createChatbotService(createAdminClient());
  return json(
    await svc.archiveKnowledgeDoc(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      extractAndHashClientIp(req),
    ),
  );
  
});
