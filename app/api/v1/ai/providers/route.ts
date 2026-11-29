import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

/** The school's own AI providers. Keys are write-only: the response carries the last four characters and nothing else. */
export const GET = tenantRoute("ai:governance", "core.ai_orchestrator", async ({ ctx }) => {
  const { providerConfig } = aiService();
  return json({ providers: await providerConfig.list(ctx), defaults: providerConfig.defaults() });
});

export const PUT = tenantRoute("ai:governance", "core.ai_orchestrator", async ({ req, ctx }) => {
  const { providerConfig } = aiService();
  return json({ providers: await providerConfig.save(ctx, await readJson(req)) });
});
