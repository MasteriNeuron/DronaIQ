import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";
import { providerEnableInput } from "@/lib/modules/ai-orchestrator/provider-config";

export const PATCH = tenantRoute<{ key: string }>("ai:governance", "core.ai_orchestrator", async ({ req, ctx, params }) => {
  const { providerConfig } = aiService();
  const { enabled } = providerEnableInput.parse(await readJson(req));
  return json({ providers: await providerConfig.setEnabled(ctx, params.key, enabled) });
});
