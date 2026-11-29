import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

/** Sends one harmless "ping" with the stored key. Only pass or fail comes back. */
export const POST = tenantRoute<{ key: string }>("ai:governance", "core.ai_orchestrator", async ({ ctx, params }) => {
  const { providerConfig } = aiService();
  return json(await providerConfig.test(ctx, params.key));
});
