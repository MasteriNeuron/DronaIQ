import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

export const POST = tenantRoute("ai:knowledge_sync", "core.ai_orchestrator", async ({ ctx }) => json(await aiService().sync.syncAnnouncements({ tenantId: ctx.tenantId, userId: ctx.userId })));
