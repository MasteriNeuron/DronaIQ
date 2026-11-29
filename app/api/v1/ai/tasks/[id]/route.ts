import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { aiService, idParam } from "@/lib/modules/ai-orchestrator/server";

export const GET = tenantRoute<{ id: string }>("ai:orchestrate", "core.ai_orchestrator", async ({ ctx, params }) => {
  const ai = aiService();
  return json(await ai.orchestrator.getTask(await ai.context(ctx), idParam.parse(params.id)));
});
