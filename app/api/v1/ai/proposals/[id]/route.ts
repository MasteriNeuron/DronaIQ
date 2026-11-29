import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService, idParam } from "@/lib/modules/ai-orchestrator/server";

/** Approve or dismiss a draft. The database decides who may (the school office, or the teacher for their own reply draft) and applies it once. */
export const PATCH = tenantRoute<{ id: string }>("ai:orchestrate", "core.ai_orchestrator", async ({ req, ctx, params }) => {
  const ai = aiService();
  return json(await ai.orchestrator.decideProposal(await ai.context(ctx), idParam.parse(params.id), await readJson(req)));
});
