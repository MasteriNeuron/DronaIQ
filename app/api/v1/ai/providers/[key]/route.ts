import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

export const DELETE = tenantRoute<{ key: string }>("ai:governance", "core.ai_orchestrator", async ({ ctx, params }) => {
  const { providerConfig } = aiService();
  return json({ providers: await providerConfig.remove(ctx, params.key) });
});
