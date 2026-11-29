import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";
import { usageQuery } from "@/lib/modules/ai-orchestrator/service";

export const GET = tenantRoute("ai:governance", "core.ai_orchestrator", async ({ url, ctx }) => {
  const q = usageQuery.parse(Object.fromEntries(url.searchParams));
  const to = q.to ?? new Date().toISOString(), from = q.from ?? new Date(Date.now() - 30 * 86_400_000).toISOString();
  const ai = aiService();
  const actx = await ai.context(ctx);
  return json({ from, to, usage: await ai.orchestrator.usage(actx, { from, to }), quota: await ai.orchestrator.quota(actx) });
});
