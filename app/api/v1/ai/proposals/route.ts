import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { aiService, compact, pageQuery, proposalFilter } from "@/lib/modules/ai-orchestrator/server";

export const GET = tenantRoute("ai:orchestrate", "core.ai_orchestrator", async ({ url, ctx }) => {
  const q = Object.fromEntries(url.searchParams);
  const page = pageQuery.parse(q), filters = proposalFilter.parse(q);
  const ai = aiService();
  return json(await ai.orchestrator.listProposals(await ai.context(ctx), compact(filters), page));
});
