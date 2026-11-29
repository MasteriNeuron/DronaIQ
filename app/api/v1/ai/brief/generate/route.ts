import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService, publicResult } from "@/lib/modules/ai-orchestrator/server";

export const POST = tenantRoute("ai:brief", "core.ai_orchestrator", async ({ req, ctx }) => {
  const ai = aiService();
  return json(publicResult(await ai.orchestrator.brief(await ai.context(ctx), await readJson(req))));
});
