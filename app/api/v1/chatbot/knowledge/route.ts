import { invalidateSchool } from "@/lib/aira/server";
import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createChatbotService } from "@/lib/modules/chatbot/service";

export const GET = tenantRoute("chatbot:admin", "core.chatbot", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createChatbotService(createAdminClient());
  const items = await svc.listKnowledgeDocs(ctx.tenantId, {
    category: url.searchParams.get("category") ?? undefined,
    audience: url.searchParams.get("audience") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("chatbot:admin", "core.chatbot", async ({ req, ctx }) => {
  invalidateSchool(ctx.tenantId);
  const svc = createChatbotService(createAdminClient());
  const created = await svc.createKnowledgeDoc(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
