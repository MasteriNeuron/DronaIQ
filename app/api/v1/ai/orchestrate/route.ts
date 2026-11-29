import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService, publicResult } from "@/lib/modules/ai-orchestrator/server";

export const POST = tenantRoute("ai:orchestrate", "core.ai_orchestrator", async ({ req, ctx }) => {
  const ai = aiService();
  const result = await ai.orchestrator.orchestrate(await ai.context(ctx), await readJson(req), req.signal);
  return json(publicResult(result));
});
