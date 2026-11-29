import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

export const POST = tenantRoute("ai:mis_query", "core.ai_orchestrator", async ({ req, ctx }) => {
  const ai = aiService();
  return json(await ai.nlMis.query(await ai.context(ctx), await readJson(req)));
});

export const GET = tenantRoute("ai:mis_query", "core.ai_orchestrator", async ({ ctx }) => {
  const ai = aiService();
  return json({ metrics: ai.nlMis.catalogue(await ai.context(ctx)) });
});
