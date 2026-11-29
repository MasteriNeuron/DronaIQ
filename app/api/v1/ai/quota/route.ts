import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

export const PATCH = tenantRoute("ai:governance", "core.ai_orchestrator", async ({ req, ctx }) => {
  const ai = aiService();
  return json(await ai.orchestrator.setQuota(await ai.context(ctx), await readJson(req)));
});
